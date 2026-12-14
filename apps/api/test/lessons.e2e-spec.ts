import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import {
  comprehensionAcceptedSchema,
  comprehensionViewSchema,
  enrollmentOverviewSchema,
  lessonProgressResultSchema,
  lessonViewSchema,
} from '@cp/shared/dto/enrollment';
import { LESSON_SECTIONS, VIDEO_GUIDE_SECTIONS } from '@cp/shared/content';
import type { TrailSlug } from '@cp/shared/public-code';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { AI_QUEUE, AiQueueService } from '../src/common/queues.module';
import { configureApp } from '../src/common/configure-app';
import { ContentService } from '../src/content/content.service';
import { AiService } from '../src/jobs/ai/ai.service';
import { DAILY_CHECK_LIMIT } from '../src/lessons/lessons.service';
import { createComprehensionProcessor } from '../src/jobs/processors/comprehension';
import {
  createEnrollment,
  createUser,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

const FS: TrailSlug = 'full-stack-engineer';
const AIE: TrailSlug = 'ai-engineer';
const EXPLANATION = 'Explico com minhas palavras: REST usa recursos e verbos HTTP com status coerentes.';

type Seed = {
  fundLessons: { id: string }[]; // fund-1 (TEXT), fund-2 (VIDEO 1000s), fund-3 (TEXT)
  nivel1Lesson: { id: string };
};

/** As chaves seguem o seed real (`<trilha>:<chave>`), então o ContentService acha o markdown em content/. */
async function seedTrail(slug: TrailSlug): Promise<Seed> {
  const prisma = getTestPrisma();
  const trail = await prisma.trail.upsert({
    where: { slug },
    update: {},
    create: { slug, name: slug, description: `Trilha ${slug}`, passingScore: 70 },
  });
  const fund = await prisma.module.create({
    data: { key: `${slug}:fundamentos`, trailId: trail.id, title: 'Fundamentos', position: 1 },
  });
  const n1 = await prisma.module.create({
    data: {
      key: `${slug}:nivel-1`,
      trailId: trail.id,
      title: 'Nível 1',
      position: 2,
      unlockRequiresModuleId: fund.id,
      unlockMinScore: 3,
    },
  });
  const mk = (key: string, moduleId: string, position: number, extra: object = {}) =>
    prisma.lesson.create({
      data: { key: `${slug}:${key}`, moduleId, title: `Aula ${key}`, type: 'TEXT', durationSec: 600, position, ...extra },
      select: { id: true },
    });
  const f1 = await mk('fund-1', fund.id, 1);
  const f2 = await mk('fund-2', fund.id, 2, {
    type: 'VIDEO',
    durationSec: 1000,
    contentUrl: 'https://www.youtube.com/watch?v=abc',
  });
  const f3 = await mk('fund-3', fund.id, 3);
  const n11 = await mk('n1-1', n1.id, 1);
  return { fundLessons: [f1, f2, f3], nivel1Lesson: n11 };
}

describe('aulas e checagem de entendimento (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  const enqueue = vi.fn();
  let seq = 0;
  let ip = '';

  const cookieFor = async (userId: string): Promise<string> => {
    const token = await app
      .get(JwtService)
      .signAsync({ sub: userId, role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
    return `cp_session=${token}`;
  };
  const call = (method: 'get' | 'post', path: string, cookie: string) =>
    request(http)[method](path).set('Cookie', cookie).set('X-Forwarded-For', ip);

  const student = async (slug: TrailSlug = FS) => {
    const e = await createEnrollment({ trail: slug });
    return { ...e, cookie: await cookieFor(e.userId) };
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      // A fila real nunca recebe jobs dos testes (um worker de dev poderia consumi-los).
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
    enqueue.mockResolvedValue({ id: 'job-1' });
    ip = `10.7.${(seq >> 8) & 255}.${++seq & 255}`;
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  it('sem sessão → 401 em todas as rotas', async () => {
    await request(http).get('/lessons/x').expect(401);
    await request(http).post('/lessons/x/progress').send({ completed: true }).expect(401);
    await request(http).post('/lessons/x/comprehension').send({ responseText: EXPLANATION }).expect(401);
    await request(http).get('/comprehension/x').expect(401);
  });

  describe('POST /lessons/:id/progress', () => {
    it('módulo do Nível 1 travado → 403 MODULE_LOCKED (progresso, leitura e checagem)', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.nivel1Lesson.id;
      const a = await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(403);
      expect(a.body).toEqual({ error: { code: 'MODULE_LOCKED', message: expect.any(String) as string } });
      await call('get', `/lessons/${id}`, s.cookie).expect(403);
      await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: EXPLANATION })
        .expect(403);
      expect(await getTestPrisma().lessonProgress.count()).toBe(0);
    });

    it('vídeo com 79% não conclui; com 80% conclui', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const video = seed.fundLessons[1]!.id;
      const r79 = await call('post', `/lessons/${video}/progress`, s.cookie).send({ watchedSeconds: 790 }).expect(200);
      expect(lessonProgressResultSchema.parse(r79.body)).toEqual({ completed: false });
      const r80 = await call('post', `/lessons/${video}/progress`, s.cookie).send({ watchedSeconds: 800 }).expect(200);
      expect(r80.body).toEqual({ completed: true });
      const row = await getTestPrisma().lessonProgress.findFirstOrThrow({ where: { lessonId: video } });
      expect(row.completedAt).not.toBeNull();
    });

    it('vídeo ignora completed: true sem ter assistido', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const res = await call('post', `/lessons/${seed.fundLessons[1]!.id}/progress`, s.cookie)
        .send({ completed: true })
        .expect(200);
      expect(res.body).toEqual({ completed: false });
    });

    it('TEXT conclui com completed: true, e só com isso', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const text = seed.fundLessons[0]!.id;
      const a = await call('post', `/lessons/${text}/progress`, s.cookie).send({ watchedSeconds: 600 }).expect(200);
      expect(a.body).toEqual({ completed: false });
      const b = await call('post', `/lessons/${text}/progress`, s.cookie).send({ completed: true }).expect(200);
      expect(b.body).toEqual({ completed: true });
    });

    it('watchedSeconds acima da duração é limitado à duração', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const video = seed.fundLessons[1]!.id;
      await call('post', `/lessons/${video}/progress`, s.cookie).send({ watchedSeconds: 86_400 }).expect(200);
      const row = await getTestPrisma().lessonProgress.findFirstOrThrow({ where: { lessonId: video } });
      expect(row.watchedSeconds).toBe(1000);
    });

    it('guarda o maior watchedSeconds e nunca apaga completedAt', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const video = seed.fundLessons[1]!.id;
      await call('post', `/lessons/${video}/progress`, s.cookie).send({ watchedSeconds: 900 }).expect(200);
      const back = await call('post', `/lessons/${video}/progress`, s.cookie).send({ watchedSeconds: 100 }).expect(200);
      expect(back.body).toEqual({ completed: true });
      const row = await getTestPrisma().lessonProgress.findFirstOrThrow({ where: { lessonId: video } });
      expect(row.watchedSeconds).toBe(900);
      expect(row.completedAt).not.toBeNull();
    });

    it('envios concorrentes não perdem progresso (fica o maior)', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const video = seed.fundLessons[1]!.id;
      const values = [100, 700, 300, 850, 500, 200];
      const res = await Promise.all(
        values.map((v) => call('post', `/lessons/${video}/progress`, s.cookie).send({ watchedSeconds: v })),
      );
      expect(res.map((r) => r.status)).toEqual(values.map(() => 200));
      const rows = await getTestPrisma().lessonProgress.findMany({ where: { lessonId: video } });
      expect(rows).toHaveLength(1);
      expect(rows[0]!.watchedSeconds).toBe(850);
      expect(rows[0]!.completedAt).not.toBeNull();
    });

    it('corpo inválido → 400; aula inexistente ou de outra trilha → 404', async () => {
      const seed = await seedTrail(FS);
      await seedTrail(AIE);
      const s = await student(FS);
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({}).expect(400);
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ watchedSeconds: -1 }).expect(400);
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true, extra: 1 }).expect(400);
      await call('post', `/lessons/nao-existe/progress`, s.cookie).send({ completed: true }).expect(404);
      const other = await getTestPrisma().lesson.findFirstOrThrow({ where: { key: `${AIE}:fund-1` } });
      const res = await call('post', `/lessons/${other.id}/progress`, s.cookie).send({ completed: true }).expect(404);
      expect(res.body).toMatchObject({ error: { code: 'NOT_FOUND' } });
    });

    it('sem matrícula ativa → 404; o progresso de um aluno não aparece para o outro', async () => {
      const seed = await seedTrail(FS);
      const id = seed.fundLessons[0]!.id;
      const noEnrollment = await createUser();
      await call('post', `/lessons/${id}/progress`, await cookieFor(noEnrollment.id)).send({ completed: true }).expect(404);

      const a = await student();
      const b = await student();
      await call('post', `/lessons/${id}/progress`, a.cookie).send({ completed: true }).expect(200);
      const view = await call('get', `/lessons/${id}`, b.cookie).expect(200);
      expect(lessonViewSchema.parse(view.body).progress).toEqual({ watchedSeconds: 0, completed: false });
    });
  });

  describe('POST /lessons/:id/comprehension e GET /comprehension/:checkId', () => {
    it('antes de concluir → 409 LESSON_NOT_COMPLETED; depois → 202 e check PENDING no banco', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      const early = await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: EXPLANATION })
        .expect(409);
      expect(early.body).toMatchObject({ error: { code: 'LESSON_NOT_COMPLETED' } });
      expect(enqueue).not.toHaveBeenCalled();

      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      const res = await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: EXPLANATION })
        .expect(202);
      const { checkId } = comprehensionAcceptedSchema.parse(res.body);
      const check = await getTestPrisma().comprehensionCheck.findUniqueOrThrow({ where: { id: checkId } });
      expect(check).toMatchObject({ status: 'PENDING', lessonId: id, enrollmentId: s.id, responseText: EXPLANATION });
      expect(enqueue).toHaveBeenCalledWith('comprehension.evaluate', { checkId }, { jobId: `comprehension-${checkId}` });
    });

    it('texto fora de 30..3000 ou com chave extra → 400', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: 'curto' }).expect(400);
      await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: 'x'.repeat(3001) })
        .expect(400);
      await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: EXPLANATION, aiLevel: 5 })
        .expect(400);
    });

    it('falha ao enfileirar → 503 e o check vira FAILED_AI (não fica preso em PENDING)', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      enqueue.mockRejectedValueOnce(new Error('redis fora'));
      const res = await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: EXPLANATION })
        .expect(503);
      expect(res.body).toMatchObject({ error: { code: 'QUEUE_UNAVAILABLE' } });
      expect(JSON.stringify(res.body)).not.toContain('redis fora');
      const check = await getTestPrisma().comprehensionCheck.findFirstOrThrow({ where: { lessonId: id } });
      expect(check.status).toBe('FAILED_AI');
    });

    it('um check PENDING recente da mesma aula bloqueia novo envio (409 CHECK_PENDING)', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION }).expect(202);
      const res = await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: EXPLANATION })
        .expect(409);
      expect(res.body).toMatchObject({ error: { code: 'CHECK_PENDING' } });
      expect(enqueue).toHaveBeenCalledTimes(1);
      expect(await getTestPrisma().comprehensionCheck.count()).toBe(1);
    });

    it('um PENDING com mais de 10 minutos não bloqueia (worker pode ter morrido)', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION }).expect(202);
      await getTestPrisma().comprehensionCheck.updateMany({ data: { createdAt: new Date(Date.now() - 11 * 60_000) } });
      await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION }).expect(202);
      expect(await getTestPrisma().comprehensionCheck.count()).toBe(2);
    });

    it('PENDING de outra aula não bloqueia', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      for (const l of [seed.fundLessons[0]!.id, seed.fundLessons[2]!.id]) {
        await call('post', `/lessons/${l}/progress`, s.cookie).send({ completed: true }).expect(200);
        await call('post', `/lessons/${l}/comprehension`, s.cookie).send({ responseText: EXPLANATION }).expect(202);
      }
    });

    it('dois envios simultâneos: um 202 e um 409 CHECK_PENDING (índice único parcial fecha a corrida)', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      const send = () => call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION });
      const [a, b] = await Promise.all([send(), send()]);
      expect([a.status, b.status].sort()).toEqual([202, 409]);
      const loser = a.status === 409 ? a : b;
      expect(loser.body).toMatchObject({ error: { code: 'CHECK_PENDING' } });
      expect(await getTestPrisma().comprehensionCheck.count()).toBe(1);
      expect(enqueue).toHaveBeenCalledTimes(1);
    });

    it('o banco recusa um 2º PENDING da mesma matrícula e aula, mas aceita PENDING de outra aula', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const prisma = getTestPrisma();
      const mk = (lessonId: string) =>
        prisma.comprehensionCheck.create({ data: { enrollmentId: s.id, lessonId, responseText: EXPLANATION } });
      await mk(seed.fundLessons[0]!.id);
      await expect(mk(seed.fundLessons[0]!.id)).rejects.toMatchObject({ code: 'P2002' });
      await mk(seed.fundLessons[2]!.id);
      // Só PENDING é único: tentativas já avaliadas convivem.
      await prisma.comprehensionCheck.updateMany({ data: { status: 'DONE' } });
      await mk(seed.fundLessons[0]!.id);
    });

    it('faxina: o PENDING com mais de 10 minutos vira FAILED_AI ao enviar de novo', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION }).expect(202);
      const old = await getTestPrisma().comprehensionCheck.findFirstOrThrow();
      await getTestPrisma().comprehensionCheck.update({
        where: { id: old.id },
        data: { createdAt: new Date(Date.now() - 11 * 60_000) },
      });
      await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION }).expect(202);
      const rows = await getTestPrisma().comprehensionCheck.findMany({ orderBy: { createdAt: 'asc' } });
      expect(rows.map((r) => r.status)).toEqual(['FAILED_AI', 'PENDING']);
    });

    describe('teto diário por usuário (todas as matrículas dele, últimas 24 h)', () => {
      const seedChecks = async (enrollmentId: string, lessonId: string, n: number, ageMs = 0) => {
        await getTestPrisma().comprehensionCheck.createMany({
          data: Array.from({ length: n }, () => ({
            enrollmentId,
            lessonId,
            responseText: EXPLANATION,
            status: 'DONE' as const,
            aiLevel: 3,
            createdAt: new Date(Date.now() - ageMs),
          })),
        });
      };

      it('o 31º check em 24 h → 429 DAILY_LIMIT; nada é criado nem enfileirado', async () => {
        expect(DAILY_CHECK_LIMIT).toBe(30);
        const seed = await seedTrail(FS);
        const other = await seedTrail(AIE);
        const s = await student();
        const id = seed.fundLessons[0]!.id;
        await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
        // 20 checks de uma matrícula antiga do mesmo aluno + 10 da atual: o teto é por usuário.
        const old = await createEnrollment({ trail: AIE, status: 'FAILED', userId: s.userId });
        await seedChecks(old.id, other.fundLessons[0]!.id, 20);
        await seedChecks(s.id, seed.fundLessons[2]!.id, 10);
        const res = await call('post', `/lessons/${id}/comprehension`, s.cookie)
          .send({ responseText: EXPLANATION })
          .expect(429);
        expect(res.body).toMatchObject({ error: { code: 'DAILY_LIMIT' } });
        expect(String((res.body as { error: { message: string } }).error.message)).toMatch(/limite diário/i);
        expect(await getTestPrisma().comprehensionCheck.count()).toBe(30);
        expect(enqueue).not.toHaveBeenCalled();
      });

      it('29 já usados → o 30º passa; checks com mais de 24 h e de outro aluno não contam', async () => {
        const seed = await seedTrail(FS);
        const s = await student();
        const other = await seedTrail(AIE);
        const stranger = await student(AIE);
        const id = seed.fundLessons[0]!.id;
        await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
        await seedChecks(s.id, seed.fundLessons[2]!.id, 29);
        await seedChecks(s.id, seed.fundLessons[2]!.id, 50, 25 * 3_600_000);
        await seedChecks(stranger.id, other.fundLessons[0]!.id, 40);
        await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION }).expect(202);
        // agora são 30 em 24 h; o PENDING anterior é recente, então o próximo cai em 429 antes do 409
        await getTestPrisma().comprehensionCheck.updateMany({ where: { status: 'PENDING' }, data: { status: 'DONE' } });
        await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION }).expect(429);
      });
    });

    it('texto com caractere nulo → 400', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: `${EXPLANATION}\u0000` })
        .expect(400);
    });

    it('GET do check: o dono recebe 200; outro aluno e id inexistente recebem 404', async () => {
      const seed = await seedTrail(FS);
      const owner = await student();
      const other = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, owner.cookie).send({ completed: true }).expect(200);
      const created = await call('post', `/lessons/${id}/comprehension`, owner.cookie)
        .send({ responseText: EXPLANATION })
        .expect(202);
      const { checkId } = comprehensionAcceptedSchema.parse(created.body);

      const mine = await call('get', `/comprehension/${checkId}`, owner.cookie).expect(200);
      expect(comprehensionViewSchema.parse(mine.body)).toEqual({ status: 'PENDING', aiLevel: null, aiFeedback: null });
      const theirs = await call('get', `/comprehension/${checkId}`, other.cookie).expect(404);
      expect(theirs.body).toMatchObject({ error: { code: 'NOT_FOUND' } });
      expect(JSON.stringify(theirs.body)).not.toContain(EXPLANATION);
      await call('get', '/comprehension/nao-existe', owner.cookie).expect(404);
    });

    it('com o processor em mock: o check vira DONE (level 4) e a aula passa a contar como concluída', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      const created = await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: EXPLANATION })
        .expect(202);
      const { checkId } = comprehensionAcceptedSchema.parse(created.body);

      const process = createComprehensionProcessor({
        prisma: getTestPrisma(),
        ai: new AiService({ mode: 'mock', model: 'mock' }),
        content: new ContentService(),
      });
      await process({ checkId });

      const done = await call('get', `/comprehension/${checkId}`, s.cookie).expect(200);
      expect(comprehensionViewSchema.parse(done.body)).toMatchObject({ status: 'DONE', aiLevel: 4 });
      const overview = await call('get', '/enrollments/me', s.cookie).expect(200);
      const lesson = enrollmentOverviewSchema.parse(overview.body).modules[0]!.lessons.find((l) => l.id === id)!;
      expect(lesson).toMatchObject({ completed: true, comprehension: { status: 'DONE', aiLevel: 4 } });
    });

    it('uma nova tentativa vale mais que a anterior (a mais recente é a atual)', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      const first = await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION }).expect(202);
      await getTestPrisma().comprehensionCheck.updateMany({ data: { status: 'DONE', aiLevel: 3, aiFeedback: 'ok' } });
      const second = await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION }).expect(202);
      const view = await call('get', `/lessons/${id}`, s.cookie).expect(200);
      const parsed = lessonViewSchema.parse(view.body);
      expect(parsed.comprehension?.checkId).toBe((second.body as { checkId: string }).checkId);
      expect(parsed.comprehension?.checkId).not.toBe((first.body as { checkId: string }).checkId);
    });
  });

  describe('GET /lessons/:id', () => {
    it('entrega a aula sem "Resumo para a IA" e sem a seção de explicação, com o explainPrompt', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      const res = await call('get', `/lessons/${id}`, s.cookie).expect(200);
      const view = lessonViewSchema.parse(res.body);

      const md = new ContentService().loadTrail(FS).lessons['fund-1']!;
      const summaryLine = md.split('## Resumo para a IA')[1]!.trim().split('\n')[0]!;
      expect(summaryLine.length).toBeGreaterThan(10);
      expect(JSON.stringify(res.body)).not.toContain('Resumo para a IA');
      expect(JSON.stringify(res.body)).not.toContain(summaryLine);
      expect(view.markdown).not.toMatch(/^##\s+Explique com suas palavras/m);
      expect(view.markdown).toContain('## Objetivo');
      expect(view.explainPrompt).toContain('POST /tarefas/5/concluir');
      expect(view).toMatchObject({
        id,
        type: 'TEXT',
        contentUrl: null,
        module: { title: 'Fundamentos' },
        progress: { watchedSeconds: 0, completed: false },
        comprehension: null,
      });
    });

    it('vídeo traz contentUrl e o progresso salvo', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[1]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ watchedSeconds: 400 }).expect(200);
      const view = lessonViewSchema.parse((await call('get', `/lessons/${id}`, s.cookie).expect(200)).body);
      expect(view).toMatchObject({
        type: 'VIDEO',
        contentUrl: 'https://www.youtube.com/watch?v=abc',
        progress: { watchedSeconds: 400, completed: false },
      });
    });

    it('aula de outra trilha, inexistente ou sem matrícula → 404', async () => {
      await seedTrail(FS);
      await seedTrail(AIE);
      const s = await student(FS);
      const other = await getTestPrisma().lesson.findFirstOrThrow({ where: { key: `${AIE}:fund-1` } });
      const res = await call('get', `/lessons/${other.id}`, s.cookie).expect(404);
      expect(res.body).toMatchObject({ error: { code: 'NOT_FOUND' } });
      await call('get', '/lessons/nao-existe', s.cookie).expect(404);
      const lonely = await createUser();
      const mine = await getTestPrisma().lesson.findFirstOrThrow({ where: { key: `${FS}:fund-1` } });
      await call('get', `/lessons/${mine.id}`, await cookieFor(lonely.id)).expect(404);
    });

    it('matrícula FAILED não dá acesso à aula', async () => {
      const seed = await seedTrail(FS);
      const e = await createEnrollment({ trail: FS, status: 'FAILED' });
      await call('get', `/lessons/${seed.fundLessons[0]!.id}`, await cookieFor(e.userId)).expect(404);
    });
  });

  describe('matrícula finalizada (APPROVED/CERTIFIED): só leitura', () => {
    for (const status of ['APPROVED', 'CERTIFIED'] as const) {
      it(`${status}: progresso e checagem → 409 ENROLLMENT_FINALIZED; aula e check continuam legíveis`, async () => {
        const seed = await seedTrail(FS);
        const s = await student();
        const [text, video] = [seed.fundLessons[0]!.id, seed.fundLessons[1]!.id];
        await call('post', `/lessons/${text}/progress`, s.cookie).send({ completed: true }).expect(200);
        await call('post', `/lessons/${video}/progress`, s.cookie).send({ watchedSeconds: 100 }).expect(200);
        const created = await call('post', `/lessons/${text}/comprehension`, s.cookie)
          .send({ responseText: EXPLANATION })
          .expect(202);
        const { checkId } = comprehensionAcceptedSchema.parse(created.body);
        await getTestPrisma().comprehensionCheck.update({
          where: { id: checkId },
          data: { status: 'DONE', aiLevel: 3, aiFeedback: 'ok' },
        });
        await getTestPrisma().enrollment.update({ where: { id: s.id }, data: { status } });
        enqueue.mockClear();

        const progress = await call('post', `/lessons/${video}/progress`, s.cookie)
          .send({ watchedSeconds: 1000 })
          .expect(409);
        expect(progress.body).toMatchObject({ error: { code: 'ENROLLMENT_FINALIZED' } });
        const check = await call('post', `/lessons/${text}/comprehension`, s.cookie)
          .send({ responseText: EXPLANATION })
          .expect(409);
        expect(check.body).toMatchObject({ error: { code: 'ENROLLMENT_FINALIZED' } });
        expect(enqueue).not.toHaveBeenCalled();

        // Nada mudou no acompanhamento.
        const rows = await getTestPrisma().lessonProgress.findMany({ where: { enrollmentId: s.id } });
        expect(rows.find((r) => r.lessonId === video)).toMatchObject({ watchedSeconds: 100, completedAt: null });
        expect(await getTestPrisma().comprehensionCheck.count({ where: { enrollmentId: s.id } })).toBe(1);

        const view = lessonViewSchema.parse((await call('get', `/lessons/${text}`, s.cookie).expect(200)).body);
        expect(view).toMatchObject({ progress: { completed: true }, comprehension: { checkId, status: 'DONE' } });
        const read = await call('get', `/comprehension/${checkId}`, s.cookie).expect(200);
        expect(comprehensionViewSchema.parse(read.body)).toMatchObject({ status: 'DONE', aiLevel: 3 });
      });
    }

    it('check enviado em ASSESSING e processado depois da finalização vira FAILED_AI sem chamar a IA', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      await getTestPrisma().enrollment.update({ where: { id: s.id }, data: { status: 'ASSESSING' } });
      const created = await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: EXPLANATION })
        .expect(202);
      const { checkId } = comprehensionAcceptedSchema.parse(created.body);
      await getTestPrisma().enrollment.update({ where: { id: s.id }, data: { status: 'APPROVED' } });

      const ai = new AiService({ mode: 'mock', model: 'mock' });
      const run = vi.spyOn(ai, 'run');
      await createComprehensionProcessor({ prisma: getTestPrisma(), ai, content: new ContentService() })({ checkId });

      expect(run).not.toHaveBeenCalled();
      const row = await getTestPrisma().comprehensionCheck.findUniqueOrThrow({ where: { id: checkId } });
      expect(row).toMatchObject({ status: 'FAILED_AI', aiLevel: null });
    });

    it('matrícula finalizada durante a chamada à IA: não grava DONE (vira FAILED_AI)', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      const created = await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: EXPLANATION })
        .expect(202);
      const { checkId } = comprehensionAcceptedSchema.parse(created.body);

      const ai = new AiService({ mode: 'mock', model: 'mock' });
      const realRun = ai.run.bind(ai);
      vi.spyOn(ai, 'run').mockImplementation(async (...args) => {
        const out = await realRun(...args);
        await getTestPrisma().enrollment.update({ where: { id: s.id }, data: { status: 'APPROVED' } });
        return out;
      });
      await createComprehensionProcessor({ prisma: getTestPrisma(), ai, content: new ContentService() })({ checkId });

      const row = await getTestPrisma().comprehensionCheck.findUniqueOrThrow({ where: { id: checkId } });
      expect(row).toMatchObject({ status: 'FAILED_AI', aiLevel: null });
    });
  });

  describe('trava do finalize (FOR UPDATE) segura as escritas da P11 (issue #35)', () => {
    /** Segura FOR UPDATE na matrícula, dispara `during`, espera ele bloquear e só então muda o status e comita. */
    const holdLockWhile = async (enrollmentId: string, during: () => Promise<unknown>) => {
      let started: Promise<unknown> | undefined;
      await getTestPrisma().$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Enrollment" WHERE id = ${enrollmentId} FOR UPDATE`;
        let settled = false;
        started = Promise.resolve(during()).finally(() => {
          settled = true;
        });
        // Espera a escrita bloquear na nossa trava (ou terminar, se nada a segurar): só então muda o status.
        for (let i = 0; i < 100 && !settled; i++) {
          // pg_locks não é cacheado dentro da transação (pg_stat_activity é).
          const waiting = await tx.$queryRaw<{ n: number }[]>`
            SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND pid <> pg_backend_pid()`;
          if (waiting[0]!.n > 0) break;
          await new Promise((r) => setTimeout(r, 50));
        }
        await tx.enrollment.update({ where: { id: enrollmentId }, data: { status: 'APPROVED' } });
      }, { timeout: 20_000 });
      return started!;
    };

    it('completedAt: a escrita espera a trava, vê APPROVED e não grava (409)', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('get', `/lessons/${id}`, s.cookie).expect(200); // aquece app e pool
      const res = (await holdLockWhile(s.id, () =>
        call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }),
      )) as request.Response;
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ error: { code: 'ENROLLMENT_FINALIZED' } });
      const row = await getTestPrisma().lessonProgress.findFirst({ where: { enrollmentId: s.id } });
      expect(row?.completedAt ?? null).toBeNull();
    });

    it('watchedSeconds que levaria à conclusão: não grava depois da finalização', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[1]!.id; // VIDEO 1000s
      await call('get', `/lessons/${id}`, s.cookie).expect(200);
      const res = (await holdLockWhile(s.id, () =>
        call('post', `/lessons/${id}/progress`, s.cookie).send({ watchedSeconds: 900 }),
      )) as request.Response;
      expect(res.status).toBe(409);
      const row = await getTestPrisma().lessonProgress.findFirst({ where: { enrollmentId: s.id } });
      expect(row?.watchedSeconds ?? 0).toBe(0);
      expect(row?.completedAt ?? null).toBeNull();
    });

    it('processor: o DONE espera a trava, vê APPROVED e o check vira FAILED_AI', async () => {
      const seed = await seedTrail(FS);
      const s = await student();
      const id = seed.fundLessons[0]!.id;
      await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
      const created = await call('post', `/lessons/${id}/comprehension`, s.cookie)
        .send({ responseText: EXPLANATION })
        .expect(202);
      const { checkId } = comprehensionAcceptedSchema.parse(created.body);
      const processor = createComprehensionProcessor({
        prisma: getTestPrisma(),
        ai: new AiService({ mode: 'mock', model: 'mock' }),
        content: new ContentService(),
      });
      await holdLockWhile(s.id, () => processor({ checkId }));
      const row = await getTestPrisma().comprehensionCheck.findUniqueOrThrow({ where: { id: checkId } });
      expect(row).toMatchObject({ status: 'FAILED_AI', aiLevel: null });
    });
  });

  it('respostas de /lessons e /comprehension nunca são cacheáveis (no-store)', async () => {
    const seed = await seedTrail(FS);
    const s = await student();
    const id = seed.fundLessons[0]!.id;
    const a = await call('get', `/lessons/${id}`, s.cookie).expect(200);
    expect(a.headers['cache-control']).toBe('no-store');
    const b = await call('get', '/comprehension/x', s.cookie).expect(404);
    expect(b.headers['cache-control']).toBe('no-store');
    const c = await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
    expect(c.headers['cache-control']).toBe('no-store');
  });

  it('id que não é uuid dá 404 NOT_FOUND, igual a um uuid inexistente', async () => {
    await seedTrail(FS);
    const s = await student();
    const missing = '3f2b8c1e-5d4a-4b7e-9c21-0a1b2c3d4e5f';
    for (const id of ['abc', "x'; drop table", '%00', missing]) {
      const g = await call('get', `/lessons/${encodeURIComponent(id)}`, s.cookie).expect(404);
      expect(g.body).toEqual({ error: { code: 'NOT_FOUND', message: expect.any(String) as string } });
      await call('post', `/lessons/${encodeURIComponent(id)}/progress`, s.cookie).send({ completed: true }).expect(404);
      await call('get', `/comprehension/${encodeURIComponent(id)}`, s.cookie).expect(404);
    }
  });

  // Por último: esgota o contador próprio da rota (cada envio custa uma chamada de IA).
  it('POST /lessons/:id/comprehension tem throttle próprio → 429', async () => {
    const seed = await seedTrail(FS);
    const s = await student();
    const id = seed.fundLessons[0]!.id;
    await call('post', `/lessons/${id}/progress`, s.cookie).send({ completed: true }).expect(200);
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) {
      const r = await call('post', `/lessons/${id}/comprehension`, s.cookie).send({ responseText: EXPLANATION });
      statuses.push(r.status);
    }
    // o 1º é aceito; os seguintes batem no check PENDING recente (409) até o throttle cortar
    expect(statuses.slice(0, 6)).toEqual([202, 409, 409, 409, 409, 409]);
    expect(statuses.slice(6)).toEqual([429, 429]);
    // as outras rotas da aula não dividem esse contador
    await call('get', `/lessons/${id}`, s.cookie).expect(200);
  });
});

/** Vídeo de apoio (P37): raiz de conteúdo fixture, sem depender do `content/` real. */
describe('vídeo de apoio na aula (e2e, P37)', () => {
  let app: INestApplication;
  let http: Server;
  let root: string;
  let seq = 0;
  let ip = '';

  const section = (t: string) => `## ${t}\ntexto de ${t}`;
  const cookieFor = async (userId: string): Promise<string> => {
    const token = await app
      .get(JwtService)
      .signAsync({ sub: userId, role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
    return `cp_session=${token}`;
  };
  const call = (method: 'get' | 'post', path: string, cookie: string) =>
    request(http)[method](path).set('Cookie', cookie).set('X-Forwarded-For', ip);

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'cp-lessons-video-'));
    const dir = join(root, FS);
    mkdirSync(join(dir, 'aulas'), { recursive: true });
    mkdirSync(join(dir, 'videos'), { recursive: true });
    const lesson = (key: string, extra: object = {}) => ({
      key,
      title: `Aula ${key}`,
      type: 'TEXT',
      durationSec: 600,
      file: `aulas/${key}.md`,
      ...extra,
    });
    const manifest = {
      slug: FS,
      name: 'FS',
      description: 'd',
      modules: [
        {
          key: 'fundamentos',
          title: 'Fundamentos',
          position: 1,
          lessons: [
            lesson('fund-1', {
              video: {
                url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
                title: 'Vídeo de apoio',
                channel: 'Canal Exemplo',
                durationSec: 540,
                guide: 'videos/fund-1.md',
                reviewed: true,
              },
            }),
            lesson('fund-2'),
            lesson('fund-3'),
          ],
        },
        { key: 'nivel-1', title: 'Nível 1', position: 2, unlockMinScore: 3, lessons: [lesson('n1-1'), lesson('n1-2'), lesson('n1-3')] },
      ],
    };
    writeFileSync(join(dir, 'trail.json'), JSON.stringify(manifest));
    for (const key of ['fund-1', 'fund-2', 'fund-3', 'n1-1', 'n1-2', 'n1-3']) {
      writeFileSync(join(dir, 'aulas', `${key}.md`), LESSON_SECTIONS.map(section).join('\n\n'));
    }
    writeFileSync(join(dir, 'videos', 'fund-1.md'), VIDEO_GUIDE_SECTIONS.map(section).join('\n\n'));

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AI_QUEUE)
      .useValue({ close: () => Promise.resolve() })
      .overrideProvider(AiQueueService)
      .useValue({ enqueue: vi.fn() })
      .overrideProvider(ContentService)
      .useValue(new ContentService(root))
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetDb();
    ip = `10.8.${(seq >> 8) & 255}.${++seq & 255}`;
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
    rmSync(root, { recursive: true, force: true });
  });

  async function setup() {
    const seed = await seedTrail(FS);
    const e = await createEnrollment({ trail: FS });
    return { seed, cookie: await cookieFor(e.userId) };
  }

  it('aula TEXT com vídeo traz youtubeId, créditos, duração e o guia', async () => {
    const { seed, cookie } = await setup();
    const res = await call('get', `/lessons/${seed.fundLessons[0]!.id}?include=video`, cookie).expect(200);
    const view = lessonViewSchema.parse(res.body);
    expect(view.type).toBe('TEXT');
    expect(view.video).toMatchObject({
      youtubeId: 'dQw4w9WgXcQ',
      title: 'Vídeo de apoio',
      channel: 'Canal Exemplo',
      durationSec: 540,
    });
    expect(view.video!.guide).toContain('## Sobre o vídeo');
  });

  it('aula sem vídeo devolve video: null', async () => {
    const { seed, cookie } = await setup();
    const res = await call('get', `/lessons/${seed.fundLessons[2]!.id}?include=video`, cookie).expect(200);
    expect(lessonViewSchema.parse(res.body).video).toBeNull();
  });

  const LEGACY_KEYS = [
    'comprehension', 'contentUrl', 'durationSec', 'explainPrompt', 'id', 'markdown', 'module', 'progress', 'title', 'type',
  ];

  it('sem ?include=video a resposta não tem a chave video e mantém exatamente o contrato antigo', async () => {
    const { seed, cookie } = await setup();
    const res = await call('get', `/lessons/${seed.fundLessons[0]!.id}`, cookie).expect(200);
    expect('video' in (res.body as object)).toBe(false);
    expect(Object.keys(res.body as object).sort()).toEqual(LEGACY_KEYS);
    expect(lessonViewSchema.safeParse(res.body).success).toBe(true);
  });

  it('?include=xyz é ignorado: 200 sem vídeo (não quebra clientes futuros)', async () => {
    const { seed, cookie } = await setup();
    const res = await call('get', `/lessons/${seed.fundLessons[0]!.id}?include=xyz`, cookie).expect(200);
    expect(Object.keys(res.body as object).sort()).toEqual(LEGACY_KEYS);
  });

  it('watchedSeconds igual à duração do vídeo não conclui a aula TEXT; só completed: true conclui', async () => {
    const { seed, cookie } = await setup();
    const id = seed.fundLessons[0]!.id;
    const a = await call('post', `/lessons/${id}/progress`, cookie).send({ watchedSeconds: 540 }).expect(200);
    expect(a.body).toEqual({ completed: false });
    const b = await call('post', `/lessons/${id}/progress`, cookie).send({ watchedSeconds: 600 }).expect(200);
    expect(b.body).toEqual({ completed: false });
    const c = await call('post', `/lessons/${id}/progress`, cookie).send({ completed: true }).expect(200);
    expect(c.body).toEqual({ completed: true });
  });
});
