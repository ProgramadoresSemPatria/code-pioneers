import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { apiErrorSchema, registerResponseSchema } from '@cp/shared/dto/auth';
import { AppModule } from '../src/app.module';
import { GithubClient, GithubError } from '../src/assessments/github.client';
import { configureApp } from '../src/common/configure-app';
import { PRACTICAL_DAILY_LIMIT } from '../src/assessments/practical.service';
import { AiQueueService } from '../src/common/queues.module';
import {
  createCompletedAssessment,
  createEnrollment,
  createPracticalWithReview,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

const PASSWORD = 'senha-forte-123';
const SHA = 'b'.repeat(40);
const SHA2 = 'd'.repeat(40);

type Job = { name: string; data: { assessmentId: string } };
const jobs: Job[] = [];
let queueDown = false;
const fakeQueue = {
  enqueue(name: string, data: { assessmentId: string }) {
    if (queueDown) return Promise.reject(new Error('redis fora'));
    jobs.push({ name, data });
    return Promise.resolve({});
  },
};

/** GitHub falso: `aluno/publico` existe; qualquer outro repositório é privado/inexistente; `aluno/quebrado` dá erro. */
const headCalls: string[] = [];
const fakeGithub = {
  headCommit(o: { owner: string; repo: string }) {
    headCalls.push(`${o.owner}/${o.repo}`);
    if (o.repo === 'quebrado') return Promise.reject(new GithubError('GitHub respondeu 500'));
    if (o.repo === 'publico2') return Promise.resolve({ sha: SHA2, defaultBranch: 'main' });
    return Promise.resolve(o.repo === 'publico' ? { sha: SHA, defaultBranch: 'main' } : null);
  },
};

let seq = 0;
const nextIp = (): string => `10.9.${(seq >> 8) & 255}.${++seq & 255}`;

describe('desafio prático (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  const prisma = getTestPrisma();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AiQueueService)
      .useValue(fakeQueue)
      .overrideProvider(GithubClient)
      .useValue(fakeGithub)
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetDb();
    jobs.length = 0;
    headCalls.length = 0;
    queueDown = false;
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  const call = (method: 'get' | 'post', path: string, cookie?: string) => {
    const r = request(http)[method](path).set('X-Forwarded-For', nextIp());
    return cookie ? r.set('Cookie', cookie) : r;
  };
  const code = (res: request.Response): string => {
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
    return (res.body as { error: { code: string } }).error.code;
  };

  /** Aluno logado, com matrícula ativa. `examDone` conclui a prova. */
  async function student(o: { examDone?: boolean } = {}) {
    const res = await call('post', '/auth/register')
      .send({ name: 'Ana Silva', email: `ana-${Math.random().toString(36).slice(2)}@example.com`, password: PASSWORD })
      .expect(201);
    const user = registerResponseSchema.parse(res.body);
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('cp_session='))!.split(';')[0]!;
    const enrollment = await createEnrollment({ userId: user.id });
    if (o.examDone ?? true) await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    return { cookie, enrollment };
  }
  const submit = (cookie: string, repoUrl: unknown = 'https://github.com/aluno/publico') =>
    call('post', '/assessments/practical', cookie).send({ repoUrl });
  const practicalOf = (enrollmentId: string) =>
    prisma.assessment.findUnique({
      where: { enrollmentId_type: { enrollmentId, type: 'PRACTICAL' } },
      include: { practicalSubmission: true },
    });

  describe('POST /assessments/practical', () => {
    it('sem autenticação → 401', async () => {
      await call('post', '/assessments/practical').send({ repoUrl: 'https://github.com/aluno/publico' }).expect(401);
      await call('post', '/assessments/a1/retry').expect(401);
      await call('get', '/assessments/a1').expect(401);
    });

    it('caminho feliz → 202 { assessmentId }, grava Assessment e PracticalSubmission e enfileira', async () => {
      const { cookie, enrollment } = await student();
      const res = await submit(cookie, 'https://github.com/aluno/publico.git/').expect(202);
      const { assessmentId } = res.body as { assessmentId: string };
      expect(Object.keys(res.body as object)).toEqual(['assessmentId']);

      const a = await practicalOf(enrollment.id);
      expect(a).toMatchObject({ id: assessmentId, type: 'PRACTICAL', status: 'AWAITING_AI', maxScore: 30, score: null });
      expect(a!.practicalSubmission).toMatchObject({
        repoUrl: 'https://github.com/aluno/publico',
        commitSha: SHA,
        testResults: { status: 'skipped' },
        aiReview: null,
      });
      expect(jobs).toEqual([{ name: 'practical.review', data: { assessmentId } }]);
    });

    it('antes de concluir a prova (ou sem prova) → 409 EXAM_PENDING, sem criar nada', async () => {
      const { cookie, enrollment } = await student({ examDone: false });
      expect(code(await submit(cookie).expect(409))).toBe('EXAM_PENDING');
      await prisma.assessment.create({ data: { enrollmentId: enrollment.id, type: 'EXAM', status: 'IN_PROGRESS', maxScore: 20 } });
      expect(code(await submit(cookie).expect(409))).toBe('EXAM_PENDING');
      expect(await practicalOf(enrollment.id)).toBeNull();
      expect(jobs).toEqual([]);
    });

    it('repositório privado ou inexistente → 422 REPO_INVALID, sem criar nada', async () => {
      const { cookie, enrollment } = await student();
      expect(code(await submit(cookie, 'https://github.com/aluno/privado').expect(422))).toBe('REPO_INVALID');
      expect(await practicalOf(enrollment.id)).toBeNull();
      expect(jobs).toEqual([]);
    });

    it.each([
      'https://gitlab.com/aluno/publico',
      'https://github.com/aluno/publico/tree/main',
      'http://github.com/aluno/publico',
      'https://user@github.com/aluno/publico',
      'javascript:alert(1)',
      '',
    ])('URL inválida %j → 422 REPO_INVALID sem consultar o GitHub', async (url) => {
      const { cookie } = await student();
      expect(code(await submit(cookie, url).expect(422))).toBe('REPO_INVALID');
      expect(headCalls).toEqual([]);
    });

    it('corpo fora do formato → 400', async () => {
      const { cookie } = await student();
      await submit(cookie, 42).expect(400);
      await call('post', '/assessments/practical', cookie).send({}).expect(400);
      await call('post', '/assessments/practical', cookie).send({ repoUrl: 'https://github.com/aluno/publico', extra: 1 }).expect(400);
    });

    it('erro do GitHub (que não é 404) → 502, não vira "privado"', async () => {
      const { cookie, enrollment } = await student();
      expect(code(await submit(cookie, 'https://github.com/aluno/quebrado').expect(502))).toBe('GITHUB_UNAVAILABLE');
      expect(await practicalOf(enrollment.id)).toBeNull();
    });

    it('segunda submissão → 409', async () => {
      const { cookie } = await student();
      await submit(cookie).expect(202);
      expect(code(await submit(cookie).expect(409))).toBe('PRACTICAL_ALREADY_SUBMITTED');
      expect(jobs).toHaveLength(1);
    });

    it('duas submissões simultâneas: uma 202 e uma 409, um só registro e um só job', async () => {
      const { cookie, enrollment } = await student();
      const results = await Promise.all([submit(cookie), submit(cookie), submit(cookie)]);
      expect(results.map((r) => r.status).sort()).toEqual([202, 409, 409]);
      expect(await prisma.assessment.count({ where: { enrollmentId: enrollment.id, type: 'PRACTICAL' } })).toBe(1);
      expect(jobs).toHaveLength(1);
    });

    it('fila fora do ar → 503 e o aluno pode tentar de novo (FAILED_AI)', async () => {
      const { cookie, enrollment } = await student();
      queueDown = true;
      expect(code(await submit(cookie).expect(503))).toBe('QUEUE_UNAVAILABLE');
      const a = (await practicalOf(enrollment.id))!;
      expect(a.status).toBe('FAILED_AI');
      queueDown = false;
      await call('post', `/assessments/${a.id}/retry`, cookie).expect(202);
      expect((await practicalOf(enrollment.id))!.status).toBe('AWAITING_AI');
      expect(jobs).toEqual([{ name: 'practical.review', data: { assessmentId: a.id } }]);
    });
  });

  describe('POST /assessments/practical: throttle próprio (#34)', () => {
    it('6º envio no mesmo minuto → 429; o contador não é o do restante do controller', async () => {
      const { cookie } = await student();
      const ip = '10.77.0.1';
      const send = () =>
        request(http)
          .post('/assessments/practical')
          .set('X-Forwarded-For', ip)
          .set('Cookie', cookie)
          .send({ repoUrl: 'gitlab.com/x/y' });
      for (let i = 0; i < 5; i += 1) await send().expect(422);
      await send().expect(429);
      // o retry (mesmo controller) tem o contador do controller, não o do envio
      await request(http).post('/assessments/nao-existe/retry').set('X-Forwarded-For', ip).set('Cookie', cookie).expect(404);
    });
  });

  describe('reenvio do prático após falha (#34, ADR 0022)', () => {
    const NEW_URL = 'https://github.com/aluno/publico2';
    async function failedPractical() {
      const s = await student();
      await submit(s.cookie).expect(202);
      const a = (await practicalOf(s.enrollment.id))!;
      await prisma.practicalSubmission.update({
        where: { assessmentId: a.id },
        data: { testResults: { status: 'failed' }, aiReview: { comments: ['x'] } },
      });
      await prisma.assessment.update({ where: { id: a.id }, data: { status: 'FAILED_AI' } });
      jobs.length = 0;
      headCalls.length = 0;
      return { ...s, assessmentId: a.id };
    }

    it('FAILED_AI + nova URL → 202, mesmo Assessment, submissão atualizada e job com a URL nova', async () => {
      const { cookie, enrollment, assessmentId } = await failedPractical();
      const res = await submit(cookie, NEW_URL).expect(202);
      expect(res.body).toEqual({ assessmentId });

      const a = (await practicalOf(enrollment.id))!;
      expect(a.id).toBe(assessmentId);
      expect(a.status).toBe('AWAITING_AI');
      expect(a.practicalSubmission).toMatchObject({
        repoUrl: NEW_URL,
        commitSha: SHA2,
        testResults: { status: 'skipped' },
        aiReview: null,
      });
      expect(headCalls).toEqual(['aluno/publico2']);
      expect(jobs).toEqual([{ name: 'practical.review', data: { assessmentId } }]);
      expect(await prisma.assessment.count({ where: { enrollmentId: enrollment.id, type: 'PRACTICAL' } })).toBe(1);
    });

    it('reenvio apaga o codeSnapshot do commit antigo (minimização, #46)', async () => {
      const { cookie, enrollment, assessmentId } = await failedPractical();
      await prisma.practicalSubmission.update({
        where: { assessmentId },
        data: { codeSnapshot: { sha: 'a'.repeat(40), files: [{ path: 'a.ts', content: 'x' }] } },
      });
      await submit(cookie, NEW_URL).expect(202);
      const a = (await practicalOf(enrollment.id))!;
      expect(a.practicalSubmission!.codeSnapshot).toBeNull();
    });

    it('FAILED_AI + URL inválida ou repositório privado → 422 e nada muda', async () => {
      const { cookie, enrollment } = await failedPractical();
      expect(code(await submit(cookie, 'https://gitlab.com/a/b').expect(422))).toBe('REPO_INVALID');
      expect(code(await submit(cookie, 'https://github.com/aluno/privado').expect(422))).toBe('REPO_INVALID');
      const a = (await practicalOf(enrollment.id))!;
      expect(a.status).toBe('FAILED_AI');
      expect(a.practicalSubmission!.repoUrl).toBe('https://github.com/aluno/publico');
      expect(jobs).toEqual([]);
    });

    it.each(['AWAITING_AI', 'COMPLETED', 'IN_PROGRESS', 'PENDING'] as const)(
      'prático em %s + novo envio → 409 PRACTICAL_ALREADY_SUBMITTED, sem mudar nada',
      async (status) => {
        const { cookie, enrollment } = await student();
        await submit(cookie).expect(202);
        const a = (await practicalOf(enrollment.id))!;
        await prisma.assessment.update({ where: { id: a.id }, data: { status } });
        jobs.length = 0;
        expect(code(await submit(cookie, NEW_URL).expect(409))).toBe('PRACTICAL_ALREADY_SUBMITTED');
        const after = (await practicalOf(enrollment.id))!;
        expect(after.status).toBe(status);
        expect(after.practicalSubmission!.repoUrl).toBe('https://github.com/aluno/publico');
        expect(jobs).toEqual([]);
      },
    );

    it('matrícula encerrada (REVOKED) não reabre: 404 ENROLLMENT_NOT_FOUND, sem mudar nada', async () => {
      const { cookie, enrollment } = await failedPractical();
      await prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: 'REVOKED' } });
      expect(code(await submit(cookie, NEW_URL).expect(404))).toBe('ENROLLMENT_NOT_FOUND');
      expect((await practicalOf(enrollment.id))!.status).toBe('FAILED_AI');
      expect(jobs).toEqual([]);
    });

    it('corrida de reenvios: só um passa, um só job', async () => {
      const { cookie, enrollment } = await failedPractical();
      const rs = await Promise.all([submit(cookie, NEW_URL), submit(cookie, NEW_URL), submit(cookie, NEW_URL)]);
      expect(rs.map((r) => r.status).sort()).toEqual([202, 409, 409]);
      expect(jobs).toHaveLength(1);
      expect((await practicalOf(enrollment.id))!.status).toBe('AWAITING_AI');
    });

    it('fila fora do ar no reenvio → 503 e volta a FAILED_AI (dá para tentar de novo)', async () => {
      const { cookie, enrollment } = await failedPractical();
      queueDown = true;
      expect(code(await submit(cookie, NEW_URL).expect(503))).toBe('QUEUE_UNAVAILABLE');
      expect((await practicalOf(enrollment.id))!.status).toBe('FAILED_AI');
      queueDown = false;
      await submit(cookie, NEW_URL).expect(202);
    });
  });

  describe('teto diário de envios (ADR 0022)', () => {
    const NEW_URL = 'https://github.com/aluno/publico2';
    const failIt = (id: string) => prisma.assessment.update({ where: { id }, data: { status: 'FAILED_AI' } });
    const attemptsOf = (userId: string) => prisma.practicalAttempt.count({ where: { userId } });
    async function seedAttempts(userId: string, assessmentId: string, n: number, ageMs = 0) {
      await prisma.practicalAttempt.createMany({
        data: Array.from({ length: n }, () => ({ userId, assessmentId, createdAt: new Date(Date.now() - ageMs) })),
      });
    }

    it('envio e reenvios gravam uma tentativa cada; 5 passam e o 6º → 429 DAILY_LIMIT sem enfileirar', async () => {
      const { cookie, enrollment } = await student();
      await submit(cookie).expect(202);
      const a = (await practicalOf(enrollment.id))!;
      for (let i = 2; i <= PRACTICAL_DAILY_LIMIT; i++) {
        await failIt(a.id);
        await submit(cookie, NEW_URL).expect(202);
      }
      expect(await attemptsOf(enrollment.userId)).toBe(PRACTICAL_DAILY_LIMIT);
      await failIt(a.id);
      jobs.length = 0;
      headCalls.length = 0;
      const res = await submit(cookie, NEW_URL).expect(429);
      expect(res.body).toEqual({
        error: { code: 'DAILY_LIMIT', message: 'Você chegou ao limite de envios do desafio de hoje. Tente de novo amanhã.' },
      });
      expect(jobs).toEqual([]);
      expect(headCalls).toEqual([]);
      expect((await practicalOf(enrollment.id))!.status).toBe('FAILED_AI');
      expect(await attemptsOf(enrollment.userId)).toBe(PRACTICAL_DAILY_LIMIT);
    });

    it('o retry (mesma URL) também conta e também bate no teto', async () => {
      const { cookie, enrollment } = await student();
      await submit(cookie).expect(202);
      const a = (await practicalOf(enrollment.id))!;
      await failIt(a.id);
      await call('post', `/assessments/${a.id}/retry`, cookie).expect(202);
      expect(await attemptsOf(enrollment.userId)).toBe(2);

      await seedAttempts(enrollment.userId, a.id, PRACTICAL_DAILY_LIMIT - 2);
      await failIt(a.id);
      jobs.length = 0;
      expect(code(await call('post', `/assessments/${a.id}/retry`, cookie).expect(429))).toBe('DAILY_LIMIT');
      expect((await practicalOf(enrollment.id))!.status).toBe('FAILED_AI');
      expect(jobs).toEqual([]);
    });

    it('envios de mais de 24 h não contam', async () => {
      const { cookie, enrollment } = await student();
      await submit(cookie).expect(202);
      const a = (await practicalOf(enrollment.id))!;
      await prisma.practicalAttempt.deleteMany({});
      await seedAttempts(enrollment.userId, a.id, 10, 24 * 3_600_000 + 60_000);
      await failIt(a.id);
      await submit(cookie, NEW_URL).expect(202);
    });

    it('tentativas de outro aluno não contam', async () => {
      const other = await student();
      await submit(other.cookie).expect(202);
      const oa = (await practicalOf(other.enrollment.id))!;
      await seedAttempts(other.enrollment.userId, oa.id, PRACTICAL_DAILY_LIMIT);

      const { cookie } = await student();
      await submit(cookie).expect(202);
    });

    it('fila fora do ar: a tentativa foi gravada (a IA não foi chamada, mas o limite é por envio)', async () => {
      const { cookie, enrollment } = await student();
      queueDown = true;
      await submit(cookie).expect(503);
      expect(await attemptsOf(enrollment.userId)).toBe(1);
    });

    it('matrícula/validação inválida (422) não grava tentativa', async () => {
      const { cookie, enrollment } = await student();
      await submit(cookie, 'https://github.com/aluno/privado').expect(422);
      expect(await attemptsOf(enrollment.userId)).toBe(0);
    });
  });

  describe('POST /assessments/:id/retry', () => {
    it('FAILED_AI → AWAITING_AI e reenfileira', async () => {
      const { cookie, enrollment } = await student();
      await submit(cookie).expect(202);
      const a = (await practicalOf(enrollment.id))!;
      await prisma.assessment.update({ where: { id: a.id }, data: { status: 'FAILED_AI' } });
      jobs.length = 0;

      const res = await call('post', `/assessments/${a.id}/retry`, cookie).expect(202);
      expect(res.body).toEqual({ assessmentId: a.id });
      expect((await practicalOf(enrollment.id))!.status).toBe('AWAITING_AI');
      expect(jobs).toEqual([{ name: 'practical.review', data: { assessmentId: a.id } }]);
    });

    it.each(['REVOKED', 'FAILED', 'APPROVED', 'CERTIFIED'] as const)(
      'matrícula %s não reabre a avaliação: 404, sem enfileirar e sem mudar o status',
      async (enrollmentStatus) => {
        const { cookie, enrollment } = await student();
        await submit(cookie).expect(202);
        const a = (await practicalOf(enrollment.id))!;
        await prisma.assessment.update({ where: { id: a.id }, data: { status: 'FAILED_AI' } });
        await prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: enrollmentStatus } });
        jobs.length = 0;

        expect(code(await call('post', `/assessments/${a.id}/retry`, cookie).expect(404))).toBe('NOT_FOUND');
        expect((await practicalOf(enrollment.id))!.status).toBe('FAILED_AI');
        expect(jobs).toEqual([]);
      },
    );

    it.each(['AWAITING_AI', 'COMPLETED', 'IN_PROGRESS', 'PENDING'] as const)('status %s → 409, sem enfileirar', async (status) => {
      const { cookie, enrollment } = await student();
      await submit(cookie).expect(202);
      const a = (await practicalOf(enrollment.id))!;
      await prisma.assessment.update({ where: { id: a.id }, data: { status } });
      jobs.length = 0;

      expect(code(await call('post', `/assessments/${a.id}/retry`, cookie).expect(409))).toBe('NOT_RETRYABLE');
      expect((await practicalOf(enrollment.id))!.status).toBe(status);
      expect(jobs).toEqual([]);
    });

    it('chamadas simultâneas enfileiram uma vez só', async () => {
      const { cookie, enrollment } = await student();
      await submit(cookie).expect(202);
      const a = (await practicalOf(enrollment.id))!;
      await prisma.assessment.update({ where: { id: a.id }, data: { status: 'FAILED_AI' } });
      jobs.length = 0;
      const rs = await Promise.all([1, 2, 3].map(() => call('post', `/assessments/${a.id}/retry`, cookie)));
      expect(rs.map((r) => r.status).sort()).toEqual([202, 409, 409]);
      expect(jobs).toHaveLength(1);
    });

    it('vale para a entrevista (interview.advance) e recusa a prova, que não passa por IA', async () => {
      const { cookie, enrollment } = await student();
      const interview = await prisma.assessment.create({
        data: { enrollmentId: enrollment.id, type: 'INTERVIEW', status: 'FAILED_AI', maxScore: 35 },
      });
      await call('post', `/assessments/${interview.id}/retry`, cookie).expect(202);
      expect(jobs).toEqual([{ name: 'interview.advance', data: { assessmentId: interview.id } }]);

      const exam = await prisma.assessment.findUniqueOrThrow({ where: { enrollmentId_type: { enrollmentId: enrollment.id, type: 'EXAM' } } });
      await prisma.assessment.update({ where: { id: exam.id }, data: { status: 'FAILED_AI' } });
      await call('post', `/assessments/${exam.id}/retry`, cookie).expect(409);
    });

    it('inexistente → 404', async () => {
      const { cookie } = await student();
      expect(code(await call('post', '/assessments/nao-existe/retry', cookie).expect(404))).toBe('NOT_FOUND');
    });
  });

  describe('isolamento entre alunos', () => {
    it('aluno B consultando ou repetindo o prático do aluno A → 404 (igual ao inexistente)', async () => {
      const a = await student();
      await submit(a.cookie).expect(202);
      const assessment = (await practicalOf(a.enrollment.id))!;
      await prisma.assessment.update({ where: { id: assessment.id }, data: { status: 'FAILED_AI' } });
      jobs.length = 0;
      const b = await student();

      const view = await call('get', `/assessments/${assessment.id}`, b.cookie).expect(404);
      const missing = await call('get', '/assessments/nao-existe', b.cookie).expect(404);
      expect(view.body).toEqual(missing.body);
      await call('post', `/assessments/${assessment.id}/retry`, b.cookie).expect(404);

      expect((await practicalOf(a.enrollment.id))!.status).toBe('FAILED_AI');
      expect(jobs).toEqual([]);
      await call('get', `/assessments/${assessment.id}`, a.cookie).expect(200);
    });
  });

  describe('GET /assessments/:id', () => {
    it('em correção: sem nota nem review; concluído: nota e review sem os pontos de decisão', async () => {
      const { cookie, enrollment } = await student();
      await submit(cookie).expect(202);
      const a = (await practicalOf(enrollment.id))!;
      const pending = await call('get', `/assessments/${a.id}`, cookie).expect(200);
      expect(pending.body).toEqual({ id: a.id, type: 'PRACTICAL', status: 'AWAITING_AI', score: null, maxScore: 30 });

      const review = {
        rubric: { architecture: 5, security: 4, codeQuality: 4, tests: 3, readme: 4 },
        comments: ['ok'],
        skills: ['api'],
        decisionPoints: [
          { file: 'a.ts', topic: 't', question: 'q?' },
          { file: 'b.ts', topic: 't', question: 'q?' },
          { file: 'c.ts', topic: 't', question: 'q?' },
        ],
      };
      await prisma.assessment.update({ where: { id: a.id }, data: { status: 'COMPLETED', score: 24 } });
      await prisma.practicalSubmission.update({ where: { assessmentId: a.id }, data: { aiReview: review } });
      const done = await call('get', `/assessments/${a.id}`, cookie).expect(200);
      expect(done.body).toEqual({
        id: a.id,
        type: 'PRACTICAL',
        status: 'COMPLETED',
        score: 24,
        maxScore: 30,
        review: { rubric: review.rubric, comments: review.comments, skills: review.skills },
      });
      expect(JSON.stringify(done.body)).not.toContain('decisionPoints');
    });

    it('prático antigo (fixture da P12, comments em string) responde com review normalizado e sem decisionPoints', async () => {
      const { cookie, enrollment } = await student();
      const a = await createPracticalWithReview(enrollment.id);
      const res = await call('get', `/assessments/${a.id}`, cookie).expect(200);
      expect((res.body as { review?: { comments: string[] } }).review?.comments).toEqual([
        'Boa estrutura e separação de camadas.',
      ]);
      expect(JSON.stringify(res.body)).not.toContain('decisionPoints');
    });
  });
});
