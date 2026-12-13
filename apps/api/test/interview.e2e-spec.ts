import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { assessmentAcceptedSchema, assessmentViewSchema } from '@cp/shared/dto/assessment';
import { apiErrorSchema } from '@cp/shared/dto/auth';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { AI_QUEUE, AiQueueService } from '../src/common/queues.module';
import {
  createCompletedAssessment,
  createEnrollment,
  createPracticalWithReview,
  createUser,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

let seq = 0;
const nextIp = (): string => `10.14.${(seq >> 8) & 255}.${++seq & 255}`;

describe('POST /assessments/interview/start (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  const prisma = getTestPrisma();
  const enqueue = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AI_QUEUE)
      .useValue({ close: () => Promise.resolve() })
      .overrideProvider(AiQueueService)
      .useValue({ enqueue })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetDb();
    enqueue.mockReset();
    enqueue.mockResolvedValue({ id: 'job-interview-1' });
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  const cookieFor = async (userId: string): Promise<string> => {
    const token = await app
      .get(JwtService)
      .signAsync({ sub: userId, role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
    return `cp_session=${token}`;
  };

  const post = (path: string, cookie?: string) => {
    const r = request(http).post(path).set('X-Forwarded-For', nextIp());
    return cookie ? r.set('Cookie', cookie) : r;
  };

  const errorCode = (res: request.Response): string => {
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
    return (res.body as { error: { code: string } }).error.code;
  };

  it('sem sessão → 401', async () => {
    const res = await post('/assessments/interview/start').expect(401);
    expect(errorCode(res)).toBe('UNAUTHORIZED');
  });

  it('sem matrícula ativa → 404', async () => {
    const user = await createUser();
    const cookie = await cookieFor(user.id);
    const res = await post('/assessments/interview/start', cookie).expect(404);
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
  });

  it('sem desafio prático ou prático não COMPLETED → 409 PRACTICAL_PENDING', async () => {
    const enrollment = await createEnrollment({ status: 'ASSESSING' });
    const cookie = await cookieFor(enrollment.userId);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);

    // Sem prático
    const missing = await post('/assessments/interview/start', cookie).expect(409);
    expect(errorCode(missing)).toBe('PRACTICAL_PENDING');
    expect(enqueue).not.toHaveBeenCalled();

    // Prático ainda em AWAITING_AI
    await prisma.assessment.create({
      data: {
        enrollmentId: enrollment.id,
        type: 'PRACTICAL',
        status: 'AWAITING_AI',
        maxScore: 30,
      },
    });
    const pending = await post('/assessments/interview/start', cookie).expect(409);
    expect(errorCode(pending)).toBe('PRACTICAL_PENDING');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('prático COMPLETED → 202 { assessmentId }, cria INTERVIEW AWAITING_AI maxScore 35 e enfileira interview.advance', async () => {
    const enrollment = await createEnrollment({ status: 'ASSESSING' });
    const cookie = await cookieFor(enrollment.userId);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    await createPracticalWithReview(enrollment.id);

    const res = await post('/assessments/interview/start', cookie).expect(202);
    const { assessmentId } = assessmentAcceptedSchema.parse(res.body);

    const assessment = await prisma.assessment.findUniqueOrThrow({ where: { id: assessmentId } });
    expect(assessment).toMatchObject({
      enrollmentId: enrollment.id,
      type: 'INTERVIEW',
      status: 'AWAITING_AI',
      maxScore: 35,
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith('interview.advance', { assessmentId });
  });

  it('chamar interview/start 2× (sequencial e em paralelo) devolve o mesmo assessmentId e enfileira só 1×', async () => {
    // Sequencial
    const e1 = await createEnrollment({ status: 'ASSESSING' });
    const c1 = await cookieFor(e1.userId);
    await createCompletedAssessment(e1.id, 'EXAM', 18);
    await createPracticalWithReview(e1.id);

    const first = await post('/assessments/interview/start', c1).expect(202);
    const second = await post('/assessments/interview/start', c1).expect(202);
    const id1 = assessmentAcceptedSchema.parse(first.body).assessmentId;
    const id2 = assessmentAcceptedSchema.parse(second.body).assessmentId;
    expect(id2).toBe(id1);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await prisma.assessment.count({ where: { enrollmentId: e1.id, type: 'INTERVIEW' } })).toBe(1);

    // Concorrente (Promise.all)
    enqueue.mockClear();
    const e2 = await createEnrollment({ status: 'ASSESSING' });
    const c2 = await cookieFor(e2.userId);
    await createCompletedAssessment(e2.id, 'EXAM', 18);
    await createPracticalWithReview(e2.id);

    const [p1, p2] = await Promise.all([
      post('/assessments/interview/start', c2),
      post('/assessments/interview/start', c2),
    ]);
    expect(p1.status).toBe(202);
    expect(p2.status).toBe(202);
    const pid1 = assessmentAcceptedSchema.parse(p1.body).assessmentId;
    const pid2 = assessmentAcceptedSchema.parse(p2.body).assessmentId;
    expect(pid2).toBe(pid1);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await prisma.assessment.count({ where: { enrollmentId: e2.id, type: 'INTERVIEW' } })).toBe(1);
  });

  it('falha/timeout ao enfileirar no Redis → marca FAILED_AI e responde 503 QUEUE_UNAVAILABLE', async () => {
    const enrollment = await createEnrollment({ status: 'ASSESSING' });
    const cookie = await cookieFor(enrollment.userId);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    await createPracticalWithReview(enrollment.id);

    enqueue.mockRejectedValueOnce(new Error('Redis não respondeu em 5000ms'));

    const res = await post('/assessments/interview/start', cookie).expect(503);
    expect(errorCode(res)).toBe('QUEUE_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('Redis');

    const assessment = await prisma.assessment.findFirstOrThrow({
      where: { enrollmentId: enrollment.id, type: 'INTERVIEW' },
    });
    expect(assessment.status).toBe('FAILED_AI');
  });

  describe('POST /assessments/interview/:id/turn, GET /assessments/:id e /retry', () => {
    async function seedInterviewInProgress() {
      const enrollment = await createEnrollment({ status: 'ASSESSING' });
      const cookie = await cookieFor(enrollment.userId);
      await createCompletedAssessment(enrollment.id, 'EXAM', 18);
      await createPracticalWithReview(enrollment.id);
      const assessment = await prisma.assessment.create({
        data: {
          enrollmentId: enrollment.id,
          type: 'INTERVIEW',
          status: 'IN_PROGRESS',
          maxScore: 35,
          interviewTurns: {
            create: {
              turnNo: 1,
              speaker: 'AI',
              text: 'Por que você usou um índice parcial para matrícula ativa?',
            },
          },
        },
        select: { id: true },
      });
      return { enrollment, cookie, assessmentId: assessment.id };
    }

    it('sem sessão → 401; outro aluno ou id inexistente → 404', async () => {
      const { assessmentId } = await seedInterviewInProgress();
      const other = await createUser();
      const otherCookie = await cookieFor(other.id);

      const unauth = await post(`/assessments/interview/${assessmentId}/turn`)
        .send({ text: 'Minha resposta técnica.' })
        .expect(401);
      expect(errorCode(unauth)).toBe('UNAUTHORIZED');

      const foreign = await post(`/assessments/interview/${assessmentId}/turn`, otherCookie)
        .send({ text: 'Minha resposta técnica.' })
        .expect(404);
      expect(errorCode(foreign)).toBe('NOT_FOUND');

      const missing = await post('/assessments/interview/00000000-0000-4000-8000-000000000000/turn', otherCookie)
        .send({ text: 'Minha resposta técnica.' })
        .expect(404);
      expect(errorCode(missing)).toBe('NOT_FOUND');
    });

    it('body inválido (vazio, > 4000, com \\u0000 ou chave extra) → 400 VALIDATION_ERROR', async () => {
      const { cookie, assessmentId } = await seedInterviewInProgress();

      for (const body of [
        { text: '' },
        { text: 'x'.repeat(4001) },
        { text: 'resposta com nulo\u0000' },
        { text: 'válida', extra: true },
      ]) {
        const res = await post(`/assessments/interview/${assessmentId}/turn`, cookie)
          .send(body)
          .expect(400);
        expect(errorCode(res)).toBe('VALIDATION_ERROR');
      }
      expect(enqueue).not.toHaveBeenCalled();
    });

    it('fluxo feliz: grava turno CANDIDATE, muda para AWAITING_AI e enfileira interview.advance; 2º seguido → 409 NOT_YOUR_TURN', async () => {
      const { cookie, assessmentId } = await seedInterviewInProgress();

      const res = await post(`/assessments/interview/${assessmentId}/turn`, cookie)
        .send({ text: 'Para garantir unicidade no banco mesmo sob concorrência.' })
        .expect(202);
      expect(assessmentAcceptedSchema.parse(res.body)).toEqual({ assessmentId });

      const updated = await prisma.assessment.findUniqueOrThrow({
        where: { id: assessmentId },
        include: { interviewTurns: { orderBy: { turnNo: 'asc' } } },
      });
      expect(updated.status).toBe('AWAITING_AI');
      expect(updated.interviewTurns).toHaveLength(2);
      expect(updated.interviewTurns[1]).toMatchObject({
        turnNo: 2,
        speaker: 'CANDIDATE',
        text: 'Para garantir unicidade no banco mesmo sob concorrência.',
      });
      expect(enqueue).toHaveBeenCalledTimes(1);
      expect(enqueue).toHaveBeenCalledWith('interview.advance', { assessmentId });

      // Segundo envio sem resposta da IA → 409 NOT_YOUR_TURN (Foco 4)
      const second = await post(`/assessments/interview/${assessmentId}/turn`, cookie)
        .send({ text: 'Tentando responder de novo.' })
        .expect(409);
      expect(errorCode(second)).toBe('NOT_YOUR_TURN');
      expect(enqueue).toHaveBeenCalledTimes(1);
    });

    it('dois turns simultâneos (Promise.all) → exatamente um 202 e um 409 NOT_YOUR_TURN', async () => {
      const { cookie, assessmentId } = await seedInterviewInProgress();

      const [r1, r2] = await Promise.all([
        post(`/assessments/interview/${assessmentId}/turn`, cookie).send({ text: 'Resposta A' }),
        post(`/assessments/interview/${assessmentId}/turn`, cookie).send({ text: 'Resposta B' }),
      ]);

      expect([r1.status, r2.status].sort()).toEqual([202, 409]);
      const turns = await prisma.interviewTurn.findMany({ where: { assessmentId } });
      expect(turns).toHaveLength(2);
      expect(enqueue).toHaveBeenCalledTimes(1);
    });

    it('falha ao enfileirar no turn → marca FAILED_AI e responde 503 QUEUE_UNAVAILABLE', async () => {
      const { cookie, assessmentId } = await seedInterviewInProgress();
      enqueue.mockRejectedValueOnce(new Error('redis down'));

      const res = await post(`/assessments/interview/${assessmentId}/turn`, cookie)
        .send({ text: 'Resposta quando fila falha.' })
        .expect(503);
      expect(errorCode(res)).toBe('QUEUE_UNAVAILABLE');

      const updated = await prisma.assessment.findUniqueOrThrow({ where: { id: assessmentId } });
      expect(updated.status).toBe('FAILED_AI');
    });

    it('GET /assessments/:id expõe turns ordenados sem rubricScores (outro aluno → 404) e /retry reenfileira interview.advance', async () => {
      const { cookie, assessmentId } = await seedInterviewInProgress();
      await prisma.interviewTurn.create({
        data: {
          assessmentId,
          turnNo: 2,
          speaker: 'CANDIDATE',
          text: 'Minha resposta avaliada.',
          rubricScores: { understanding: 5, reasoning: 4, depth: 4 },
        },
      });
      await prisma.assessment.update({ where: { id: assessmentId }, data: { status: 'FAILED_AI' } });

      const viewRes = await request(http)
        .get(`/assessments/${assessmentId}`)
        .set('Cookie', cookie)
        .set('X-Forwarded-For', nextIp())
        .expect(200);
      const view = assessmentViewSchema.parse(viewRes.body);
      expect(view.turns).toEqual([
        { turnNo: 1, speaker: 'AI', text: 'Por que você usou um índice parcial para matrícula ativa?' },
        { turnNo: 2, speaker: 'CANDIDATE', text: 'Minha resposta avaliada.' },
      ]);
      expect(JSON.stringify(viewRes.body)).not.toContain('rubricScores');

      const other = await createUser();
      await request(http)
        .get(`/assessments/${assessmentId}`)
        .set('Cookie', await cookieFor(other.id))
        .set('X-Forwarded-For', nextIp())
        .expect(404);

      const retryRes = await post(`/assessments/${assessmentId}/retry`, cookie).expect(202);
      expect(assessmentAcceptedSchema.parse(retryRes.body)).toEqual({ assessmentId });
      expect(enqueue).toHaveBeenCalledWith('interview.advance', { assessmentId });
    });

    it('matrícula em IN_PROGRESS com prático COMPLETED inicia (202) e aceita turn (202)', async () => {
      const enrollment = await createEnrollment({ status: 'IN_PROGRESS' });
      const cookie = await cookieFor(enrollment.userId);
      await createCompletedAssessment(enrollment.id, 'EXAM', 18);
      await createPracticalWithReview(enrollment.id);

      const startRes = await post('/assessments/interview/start', cookie).expect(202);
      const { assessmentId } = assessmentAcceptedSchema.parse(startRes.body);
      expect(enqueue).toHaveBeenCalledTimes(1);
      expect(enqueue).toHaveBeenCalledWith('interview.advance', { assessmentId });

      // Simula a 1ª pergunta gerada pelo worker
      await prisma.$transaction([
        prisma.assessment.update({ where: { id: assessmentId }, data: { status: 'IN_PROGRESS' } }),
        prisma.interviewTurn.create({
          data: {
            assessmentId,
            turnNo: 1,
            speaker: 'AI',
            text: 'Explique a decisão de arquitetura do seu prático.',
          },
        }),
      ]);

      const turnRes = await post(`/assessments/interview/${assessmentId}/turn`, cookie)
        .send({ text: 'Separei em módulos para isolar regras de negócio.' })
        .expect(202);
      expect(assessmentAcceptedSchema.parse(turnRes.body)).toEqual({ assessmentId });
      expect(enqueue).toHaveBeenCalledTimes(2);
    });
  });
});
