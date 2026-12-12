import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { apiErrorSchema } from '@cp/shared/dto/auth';
import {
  challengeDtoSchema,
  enrollmentCreatedSchema,
  enrollmentOverviewSchema,
  trailSummarySchema,
  type EnrollmentOverview,
} from '@cp/shared/dto/enrollment';
import type { TrailSlug } from '@cp/shared/public-code';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { ContentService } from '../src/content/content.service';
import {
  createEnrollment,
  createTrailWithModules,
  createUser,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
  type TestTrailWithModules,
} from './factories';

const PASSWORD = 'senha-forte-123';
const FS: TrailSlug = 'full-stack-engineer';
const AI: TrailSlug = 'ai-engineer';
let seq = 0;
/** IP próprio por teste (o app confia em 1 proxy): o throttle de /auth/login não vaza entre testes. */
const nextIp = (): string => `10.1.${(seq >> 8) & 255}.${++seq & 255}`;

describe('trilhas e matrícula (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  let ip: string;
  let contentRoot: string;

  beforeAll(async () => {
    contentRoot = mkdtempSync(join(tmpdir(), 'cp-e2e-content-'));
    const dir = join(contentRoot, FS);
    mkdirSync(join(dir, 'amostras'), { recursive: true });
    writeFileSync(join(dir, 'trail.json'), '{"segredo":true}');
    writeFileSync(join(dir, 'desafio.md'), '# Desafio\n\nConstrua uma API.\n');
    writeFileSync(
      join(dir, 'rubrica.md'),
      '# Rubrica\n\n## Critérios\nArquitetura.\n\n## Foco da entrevista\nSEGREDO-ENTREVISTA\n\n## Notas\nFim.\n',
    );
    writeFileSync(join(dir, 'amostras', 'exemplo.csv'), 'a,b\n1,2\n');
    writeFileSync(join(dir, 'amostras', '日本.csv'), 'x\n');
    writeFileSync(join(dir, 'amostras', '.oculto'), 'segredo');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ContentService)
      .useValue(new ContentService(contentRoot))
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetDb();
    ip = nextIp();
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
    rmSync(contentRoot, { recursive: true, force: true });
  });

  const get = (path: string, cookie?: string) => {
    const r = request(http).get(path).set('X-Forwarded-For', ip);
    return cookie ? r.set('Cookie', cookie) : r;
  };
  const post = (path: string, body: unknown, cookie?: string) => {
    const r = request(http).post(path).set('X-Forwarded-For', ip);
    if (cookie) r.set('Cookie', cookie);
    return r.send(body as object);
  };
  const errorCode = (res: request.Response): string => {
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
    return (res.body as { error: { code: string } }).error.code;
  };

  /** Cria o aluno e faz login real; devolve o id e o cookie `cp_session`. */
  const student = async () => {
    const user = await createUser({ password: PASSWORD });
    const res = await post('/auth/login', { email: user.email, password: PASSWORD }).expect(200);
    const raw = ([res.headers['set-cookie']] as unknown as string[][]).flat().find((c) => c.startsWith('cp_session='));
    if (!raw) throw new Error('sem cookie cp_session');
    return { id: user.id, cookie: raw.split(';')[0]! };
  };
  const overview = async (cookie: string): Promise<EnrollmentOverview> => {
    const res = await get('/enrollments/me', cookie).expect(200);
    return enrollmentOverviewSchema.parse(res.body);
  };
  const unlocked = (o: EnrollmentOverview): Record<string, boolean> =>
    Object.fromEntries(o.modules.map((m) => [m.title, m.unlocked]));

  async function completeFundamentos(enrollmentId: string, t: TestTrailWithModules, level: number) {
    const prisma = getTestPrisma();
    for (const lessonId of t.fundamentosLessonIds) {
      await prisma.lessonProgress.create({
        data: { enrollmentId, lessonId, watchedSeconds: 600, completedAt: new Date() },
      });
      await prisma.comprehensionCheck.create({
        data: { enrollmentId, lessonId, status: 'DONE', responseText: 'x'.repeat(40), aiLevel: level },
      });
    }
  }

  describe('POST /enrollments', () => {
    it('201 { id, status } e vira a matrícula ativa', async () => {
      await createTrailWithModules(FS);
      const s = await student();
      const res = await post('/enrollments', { trailSlug: FS }, s.cookie).expect(201);
      const created = enrollmentCreatedSchema.parse(res.body);
      expect(created.status).toBe('IN_PROGRESS');
      const o = await overview(s.cookie);
      expect(o.enrollment).toMatchObject({ id: created.id, trail: { slug: FS } });
    });

    it('respostas de /enrollments levam Cache-Control: no-store', async () => {
      await createTrailWithModules(FS);
      const s = await student();
      const created = await post('/enrollments', { trailSlug: FS }, s.cookie).expect(201);
      expect(created.headers['cache-control']).toBe('no-store');
      expect((await get('/enrollments/me', s.cookie).expect(200)).headers['cache-control']).toBe('no-store');
      expect((await get('/enrollments/me').expect(401)).headers['cache-control']).toBe('no-store');
    });

    it('duas matrículas simultâneas em trilhas diferentes: exatamente [201, 409 ACTIVE_ENROLLMENT]', async () => {
      await createTrailWithModules(FS);
      await createTrailWithModules(AI);
      const s = await student();
      const results = await Promise.all([
        post('/enrollments', { trailSlug: FS }, s.cookie),
        post('/enrollments', { trailSlug: AI }, s.cookie),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(errorCode(results.find((r) => r.status === 409)!)).toBe('ACTIVE_ENROLLMENT');
      expect(await getTestPrisma().enrollment.count({ where: { userId: s.id } })).toBe(1);
    });

    it('matrícula FAILED não bloqueia uma nova', async () => {
      await createTrailWithModules(FS);
      const s = await student();
      await createEnrollment({ userId: s.id, trail: FS, status: 'FAILED' });
      await post('/enrollments', { trailSlug: FS }, s.cookie).expect(201);
    });

    it('já com matrícula ativa: 409 ACTIVE_ENROLLMENT', async () => {
      await createTrailWithModules(FS);
      const s = await student();
      await createEnrollment({ userId: s.id, trail: FS });
      const res = await post('/enrollments', { trailSlug: FS }, s.cookie).expect(409);
      expect(errorCode(res)).toBe('ACTIVE_ENROLLMENT');
    });

    it('401 sem cookie', async () => {
      const res = await post('/enrollments', { trailSlug: FS }).expect(401);
      expect(errorCode(res)).toBe('UNAUTHORIZED');
    });

    it('404 para trilha inexistente', async () => {
      const s = await student();
      const res = await post('/enrollments', { trailSlug: FS }, s.cookie).expect(404);
      expect(errorCode(res)).toBe('NOT_FOUND');
    });

    it('400 para corpo inválido', async () => {
      const s = await student();
      await post('/enrollments', { trailSlug: 'inexistente' }, s.cookie).expect(400);
      await post('/enrollments', {}, s.cookie).expect(400);
      await post('/enrollments', { trailSlug: FS, extra: 1 }, s.cookie).expect(400);
    });
  });

  describe('GET /enrollments/me', () => {
    it('401 sem cookie', async () => {
      await get('/enrollments/me').expect(401);
    });

    it('sem matrícula: payload vazio', async () => {
      const s = await student();
      const res = await get('/enrollments/me', s.cookie).expect(200);
      expect(res.body).toEqual({
        enrollment: null,
        modules: [],
        assessments: { exam: null, practical: null, interview: null },
        canStartExam: false,
      });
    });

    it('logo após matricular: Fundamentos liberado, Nível 1 travado, canStartExam false', async () => {
      await createTrailWithModules(FS);
      const s = await student();
      await post('/enrollments', { trailSlug: FS }, s.cookie).expect(201);
      const o = await overview(s.cookie);
      expect(o.modules.map((m) => [m.title, m.position, m.lessons.length])).toEqual([
        ['Fundamentos', 1, 3],
        ['Nível 1', 2, 1],
      ]);
      expect(unlocked(o)).toEqual({ Fundamentos: true, 'Nível 1': false });
      expect(o.modules[0]!.lessons.every((l) => !l.completed && l.comprehension === null)).toBe(true);
      expect(o.canStartExam).toBe(false);
    });

    it('Fundamentos concluído com nível 4: Nível 1 liberado', async () => {
      const t = await createTrailWithModules(FS);
      const s = await student();
      const e = await createEnrollment({ userId: s.id, trail: FS });
      await completeFundamentos(e.id, t, 4);
      const o = await overview(s.cookie);
      expect(unlocked(o)).toEqual({ Fundamentos: true, 'Nível 1': true });
      expect(o.modules[0]!.lessons[0]).toMatchObject({
        completed: true,
        comprehension: { status: 'DONE', aiLevel: 4 },
      });
      expect(o.canStartExam).toBe(false); // falta a aula do Nível 1
    });

    it('Fundamentos concluído com nível 2: Nível 1 continua travado', async () => {
      const t = await createTrailWithModules(FS);
      const s = await student();
      const e = await createEnrollment({ userId: s.id, trail: FS });
      await completeFundamentos(e.id, t, 2);
      expect(unlocked(await overview(s.cookie))['Nível 1']).toBe(false);
    });

    it('todas as aulas concluídas e sem prova: canStartExam true', async () => {
      const t = await createTrailWithModules(FS);
      const s = await student();
      const e = await createEnrollment({ userId: s.id, trail: FS });
      await completeFundamentos(e.id, t, 4);
      const prisma = getTestPrisma();
      const lessonId = t.nivel1LessonIds[0]!;
      await prisma.lessonProgress.create({ data: { enrollmentId: e.id, lessonId, completedAt: new Date() } });
      await prisma.comprehensionCheck.create({
        data: { enrollmentId: e.id, lessonId, status: 'DONE', responseText: 'x'.repeat(40), aiLevel: 3 },
      });
      expect((await overview(s.cookie)).canStartExam).toBe(true);
      await prisma.assessment.create({ data: { enrollmentId: e.id, type: 'EXAM', maxScore: 20 } });
      const o = await overview(s.cookie);
      expect(o.canStartExam).toBe(false);
      expect(o.assessments.exam).toMatchObject({ status: 'PENDING', score: null });
    });

    it('concluída sem check DONE (só PENDING) não conta como completed; usa a check mais recente', async () => {
      const t = await createTrailWithModules(FS);
      const s = await student();
      const e = await createEnrollment({ userId: s.id, trail: FS });
      const prisma = getTestPrisma();
      const lessonId = t.fundamentosLessonIds[0]!;
      await prisma.lessonProgress.create({ data: { enrollmentId: e.id, lessonId, completedAt: new Date() } });
      await prisma.comprehensionCheck.create({
        data: {
          enrollmentId: e.id, lessonId, status: 'DONE', responseText: 'x'.repeat(40), aiLevel: 2,
          createdAt: new Date(Date.now() - 60_000),
        },
      });
      await prisma.comprehensionCheck.create({
        data: { enrollmentId: e.id, lessonId, status: 'PENDING', responseText: 'x'.repeat(40) },
      });
      const l = (await overview(s.cookie)).modules[0]!.lessons[0]!;
      expect(l.completed).toBe(true); // existe check DONE
      expect(l.comprehension?.status).toBe('PENDING'); // a mais recente
    });

    it('checagens com o mesmo createdAt: a atual é a de maior id, de forma determinística', async () => {
      const t = await createTrailWithModules(FS);
      const s = await student();
      const e = await createEnrollment({ userId: s.id, trail: FS });
      const prisma = getTestPrisma();
      const lessonId = t.fundamentosLessonIds[0]!;
      await prisma.lessonProgress.create({ data: { enrollmentId: e.id, lessonId, completedAt: new Date() } });
      const createdAt = new Date(Date.now() - 30_000);
      const base = { enrollmentId: e.id, lessonId, status: 'DONE' as const, responseText: 'x'.repeat(40), createdAt };
      // Insere primeiro a de maior id, para a ordem física não coincidir com o desempate esperado.
      await prisma.comprehensionCheck.create({
        data: { ...base, id: 'ffffffff-0000-4000-8000-000000000002', aiLevel: 4, aiFeedback: 'maior-id' },
      });
      await prisma.comprehensionCheck.create({
        data: { ...base, id: 'ffffffff-0000-4000-8000-000000000001', aiLevel: 2, aiFeedback: 'menor-id' },
      });
      for (let i = 0; i < 3; i++) {
        const l = (await overview(s.cookie)).modules[0]!.lessons[0]!;
        expect(l.comprehension).toMatchObject({ status: 'DONE', aiLevel: 4, aiFeedback: 'maior-id' });
      }
    });

    it('só matrícula FAILED: payload vazio e canStartExam false', async () => {
      await createTrailWithModules(FS);
      const s = await student();
      await createEnrollment({ userId: s.id, trail: FS, status: 'FAILED' });
      const res = await get('/enrollments/me', s.cookie).expect(200);
      expect(res.body).toEqual({
        enrollment: null,
        modules: [],
        assessments: { exam: null, practical: null, interview: null },
        canStartExam: false,
      });
    });

    it('aluno B não vê a matrícula do aluno A', async () => {
      await createTrailWithModules(FS);
      const a = await student();
      await post('/enrollments', { trailSlug: FS }, a.cookie).expect(201);
      const b = await student();
      const res = await get('/enrollments/me', b.cookie).expect(200);
      expect((res.body as EnrollmentOverview).enrollment).toBeNull();
      expect((res.body as EnrollmentOverview).modules).toEqual([]);
    });
  });

  describe('GET /trails', () => {
    it('lista as trilhas ordenadas por nome, sem autenticação', async () => {
      await createTrailWithModules(FS);
      await createTrailWithModules(AI);
      const res = await get('/trails').expect(200);
      const list = (res.body as unknown[]).map((t) => trailSummarySchema.parse(t));
      expect(list.map((t) => t.slug)).toEqual([AI, FS]);
    });
  });

  describe('GET /trails/:slug/challenge', () => {
    it('devolve o markdown, a rubrica e as amostras com url', async () => {
      const res = await get(`/trails/${FS}/challenge`).expect(200);
      const dto = challengeDtoSchema.parse(res.body);
      expect(dto.desafio).toContain('Construa uma API');
      expect(dto.rubrica).toContain('Critérios');
      expect(dto.rubrica).toContain('## Notas');
      expect(dto.amostras).toEqual([
        { name: 'exemplo.csv', url: `/trails/${FS}/challenge/amostras/exemplo.csv` },
        { name: '日本.csv', url: `/trails/${FS}/challenge/amostras/${encodeURIComponent('日本.csv')}` },
      ]);
    });

    it('a rubrica pública não traz a seção "Foco da entrevista"', async () => {
      const res = await get(`/trails/${FS}/challenge`).expect(200);
      const { rubrica } = challengeDtoSchema.parse(res.body);
      expect(rubrica).not.toContain('SEGREDO-ENTREVISTA');
      expect(rubrica).not.toMatch(/foco da entrevista/i);
    });

    it('429 depois de 60 requisições por minuto no mesmo IP', async () => {
      for (let i = 0; i < 60; i++) await get('/trails').expect(200);
      expect(errorCode(await get('/trails').expect(429))).toBe('TOO_MANY_REQUESTS');
    });

    it('404 para slug inválido e para trilha sem desafio.md', async () => {
      expect(errorCode(await get('/trails/..%2F..%2Fetc/challenge').expect(404))).toBe('NOT_FOUND');
      expect(errorCode(await get('/trails/nao-existe/challenge').expect(404))).toBe('NOT_FOUND');
      expect(errorCode(await get(`/trails/${AI}/challenge`).expect(404))).toBe('NOT_FOUND');
    });

    it('baixa a amostra como attachment, octet-stream e nosniff', async () => {
      const res = await get(`/trails/${FS}/challenge/amostras/exemplo.csv`).expect(200);
      expect(res.headers['content-disposition']).toBe('attachment; filename=exemplo.csv');
      expect(res.headers['content-type']).toMatch(/^application\/octet-stream/);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['cache-control']).toBe('public, max-age=3600');
      expect((res.body as Buffer).toString()).toBe('a,b\n1,2\n');
    });

    it('baixa amostra com nome UTF-8 (filename*) sem erro 500', async () => {
      const res = await get(`/trails/${FS}/challenge/amostras/${encodeURIComponent('日本.csv')}`).expect(200);
      expect(res.headers['content-disposition']).toMatch(/^attachment;.*filename\*=UTF-8''/);
      expect(res.headers['content-type']).toMatch(/^application\/octet-stream/);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
    });

    it('404 para dotfile em amostras/', async () => {
      await get(`/trails/${FS}/challenge/amostras/.oculto`).expect(404);
    });

    it('404 para nome fora da lista e para path traversal', async () => {
      await get(`/trails/${FS}/challenge/amostras/outro.csv`).expect(404);
      await get(`/trails/${FS}/challenge/amostras/..%2Ftrail.json`).expect(404);
      await get(`/trails/${FS}/challenge/amostras/trail.json`).expect(404);
      await get(`/trails/..%2F${FS}/challenge/amostras/exemplo.csv`).expect(404);
    });
  });
});
