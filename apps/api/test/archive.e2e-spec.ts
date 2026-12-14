import { generateKeyPairSync } from 'node:crypto';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { enrollmentOverviewSchema } from '@cp/shared/dto/enrollment';
import { finalizeResultSchema } from '@cp/shared/dto/result';
import { computeTrackingScore } from '@cp/shared/score';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runSeed } from '../prisma/seed/index';
import { AppModule } from '../src/app.module';
import { issueCertificate } from '../src/certificates/issue.service';
import { configureApp } from '../src/common/configure-app';
import { ContentService, type LoadedTrail } from '../src/content/content.service';
import {
  completeAllLessons,
  createCompletedAssessment,
  createEnrollment,
  createUser,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

// ADR 0023 (issue #10): o seed arquiva aula e módulo removidos do trail.json, sem apagar o histórico.

type Mod = LoadedTrail['manifest']['modules'][number];
const lesson = (key: string): Mod['lessons'][number] => ({
  key,
  title: `Aula ${key}`,
  type: 'TEXT',
  durationSec: 600,
  file: `aulas/${key}.md`,
});
const FUND: Mod = {
  key: 'fundamentos',
  title: 'Fundamentos',
  position: 1,
  lessons: [lesson('a'), lesson('b')],
};
const NIVEL1: Mod = {
  key: 'nivel-1',
  title: 'Nível 1',
  position: 2,
  unlockMinScore: 3,
  lessons: [lesson('c'), lesson('d')],
};
const without = (m: Mod, key: string): Mod => ({
  ...m,
  lessons: m.lessons.filter((l) => l.key !== key),
});

const contentWith = (modules: Mod[]): ContentService =>
  ({
    listTrailSlugs: () => ['full-stack-engineer'] as const,
    loadTrail: () =>
      ({
        manifest: {
          slug: 'full-stack-engineer',
          name: 'Full Stack',
          description: 'Teste',
          modules,
        },
        lessons: Object.fromEntries(
          modules.flatMap((m) => m.lessons).map((l) => [l.key, `# ${l.title}\n\nConteúdo.\n`]),
        ),
        videoGuides: {},
        questions: null,
      }) as unknown as LoadedTrail,
  }) as unknown as ContentService;

const FULL = [FUND, NIVEL1];
const NO_B = [without(FUND, 'b'), NIVEL1];
const NO_NIVEL1 = [FUND];

describe('seed arquiva aula e módulo removidos (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  let seq = 0;
  const prisma = getTestPrisma();
  const seed = (modules: Mod[]) =>
    runSeed({ prisma, content: contentWith(modules), adminPassword: '' });

  const cookieFor = async (userId: string): Promise<string> =>
    `cp_session=${await app
      .get(JwtService)
      .signAsync(
        { sub: userId, role: 'STUDENT', sv: 0 },
        { algorithm: 'HS256', expiresIn: '1h' },
      )}`;
  const call = (method: 'get' | 'post', path: string, cookie: string) =>
    request(http)
      [method](path)
      .set('Cookie', cookie)
      .set('X-Forwarded-For', `10.23.${(seq >> 8) & 255}.${++seq & 255}`);
  const lessonId = async (key: string): Promise<string> =>
    (await prisma.lesson.findUniqueOrThrow({ where: { key: `full-stack-engineer:${key}` } })).id;
  const overview = async (cookie: string) => {
    const res = await call('get', '/enrollments/me', cookie).expect(200);
    return enrollmentOverviewSchema.parse(res.body);
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      // Markdown das aulas fictícias (as chaves a-d não existem em content/).
      .overrideProvider(ContentService)
      .useValue(contentWith(FULL))
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  async function student(status: 'IN_PROGRESS' | 'ASSESSING' = 'IN_PROGRESS') {
    const user = await createUser();
    const enrollment = await createEnrollment({ userId: user.id, status });
    return { enrollment, cookie: await cookieFor(user.id) };
  }

  it('aula removida fica arquivada, progresso e checagens continuam e a aula some da visão geral e do acesso', async () => {
    await seed(FULL);
    const { enrollment, cookie } = await student();
    await completeAllLessons(enrollment.id, 4);
    const bId = await lessonId('b');

    await seed(NO_B);

    const b = await prisma.lesson.findUniqueOrThrow({ where: { id: bId } });
    expect(b.archivedAt).not.toBeNull();
    expect(await prisma.lessonProgress.count({ where: { enrollmentId: enrollment.id } })).toBe(4);
    expect(await prisma.comprehensionCheck.count({ where: { enrollmentId: enrollment.id } })).toBe(
      4,
    );

    const ov = await overview(cookie);
    expect(ov.modules.flatMap((m) => m.lessons.map((l) => l.title))).toEqual([
      'Aula a',
      'Aula c',
      'Aula d',
    ]);
    const res = await call('get', `/lessons/${bId}`, cookie).expect(404);
    expect(res.body).toMatchObject({ error: { code: 'NOT_FOUND' } });
    await call('post', `/lessons/${bId}/progress`, cookie).send({ completed: true }).expect(404);
    await call('post', `/lessons/${bId}/comprehension`, cookie)
      .send({ responseText: 'Explico com minhas palavras o conteúdo da aula arquivada.' })
      .expect(404);
  });

  it('o arquivamento preserva a data original e rodar o seed de novo não muda nada', async () => {
    await seed(FULL);
    await seed(NO_B);
    const first = (
      await prisma.lesson.findUniqueOrThrow({ where: { key: 'full-stack-engineer:b' } })
    ).archivedAt;
    await seed(NO_B);
    const second = (
      await prisma.lesson.findUniqueOrThrow({ where: { key: 'full-stack-engineer:b' } })
    ).archivedAt;
    expect(second?.getTime()).toBe(first?.getTime());
  });

  it('aula que volta ao trail.json é desarquivada e o progresso volta a contar', async () => {
    await seed(FULL);
    const { enrollment, cookie } = await student();
    await completeAllLessons(enrollment.id, 4);
    await seed(NO_B);

    await seed(FULL);

    const b = await prisma.lesson.findUniqueOrThrow({ where: { key: 'full-stack-engineer:b' } });
    expect(b.archivedAt).toBeNull();
    const ov = await overview(cookie);
    const lessons = ov.modules.flatMap((m) => m.lessons);
    expect(lessons).toHaveLength(4);
    expect(lessons.every((l) => l.completed)).toBe(true);
    await call('get', `/lessons/${b.id}`, cookie).expect(200);
  });

  it('módulo removido é arquivado com suas aulas, sem apagar histórico; ao voltar, é desarquivado', async () => {
    await seed(FULL);
    const { enrollment, cookie } = await student();
    await completeAllLessons(enrollment.id, 4);

    await seed(NO_NIVEL1);

    const mod = await prisma.module.findUniqueOrThrow({
      where: { key: 'full-stack-engineer:nivel-1' },
    });
    expect(mod.archivedAt).not.toBeNull();
    expect(
      await prisma.lesson.count({ where: { moduleId: mod.id, archivedAt: { not: null } } }),
    ).toBe(2);
    expect(await prisma.lessonProgress.count({ where: { enrollmentId: enrollment.id } })).toBe(4);
    const ov = await overview(cookie);
    expect(ov.modules.map((m) => m.title)).toEqual(['Fundamentos']);
    await call('get', `/lessons/${await lessonId('c')}`, cookie).expect(404);

    await seed(FULL);

    expect(
      (await prisma.module.findUniqueOrThrow({ where: { id: mod.id } })).archivedAt,
    ).toBeNull();
    expect((await overview(cookie)).modules.map((m) => m.title)).toEqual([
      'Fundamentos',
      'Nível 1',
    ]);
  });

  it('módulo de pré-requisito removido: o seguinte deixa de exigi-lo e não fica travado para sempre', async () => {
    await seed(FULL);
    const { cookie } = await student();

    await seed([{ ...NIVEL1, position: 2 }]);

    const nivel1 = await prisma.module.findUniqueOrThrow({
      where: { key: 'full-stack-engineer:nivel-1' },
    });
    expect(nivel1.unlockRequiresModuleId).toBeNull();
    const ov = await overview(cookie);
    expect(ov.modules).toHaveLength(1);
    expect(ov.modules[0]!.unlocked).toBe(true);
  });

  it('exam/start: aula arquivada e pendente não bloqueia; aula reintroduzida e pendente bloqueia', async () => {
    await seed(FULL);
    const { enrollment, cookie } = await student();
    await completeAllLessons(enrollment.id, 4);
    const bId = await lessonId('b');
    await prisma.lessonProgress.delete({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId: bId } },
    });
    const blocked = await call('post', '/assessments/exam/start', cookie).expect(403);
    expect(blocked.body).toMatchObject({ error: { code: 'LESSONS_INCOMPLETE' } });

    await seed(NO_B);
    const res = await call('post', '/assessments/exam/start', cookie);
    expect((res.body as { error?: { code: string } }).error?.code).not.toBe('LESSONS_INCOMPLETE');

    await seed(FULL);
    await call('post', '/assessments/exam/start', cookie).expect(403);
  });

  /** a e d concluídas com nível 4; c pendente; b (arquivada) concluída com nível 1. */
  async function trackingScenario(status: 'ASSESSING' | 'APPROVED') {
    await seed(FULL);
    const { enrollment, cookie } = await student(status === 'APPROVED' ? 'ASSESSING' : status);
    await completeAllLessons(enrollment.id, 4);
    await prisma.comprehensionCheck.updateMany({
      where: { enrollmentId: enrollment.id, lessonId: await lessonId('b') },
      data: { aiLevel: 1 },
    });
    const cId = await lessonId('c');
    await prisma.lessonProgress.delete({
      where: { enrollmentId_lessonId: { enrollmentId: enrollment.id, lessonId: cId } },
    });
    await prisma.comprehensionCheck.deleteMany({
      where: { enrollmentId: enrollment.id, lessonId: cId },
    });
    await seed(NO_B);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    await createCompletedAssessment(enrollment.id, 'PRACTICAL', 26);
    await createCompletedAssessment(enrollment.id, 'INTERVIEW', 31);
    // Ativas: a, c, d (3). Concluídas ativas: a, d (2). Média de IA das ativas: 4 (a e d).
    return {
      enrollment,
      cookie,
      expected: computeTrackingScore({ completedLessons: 2, totalLessons: 3, avgAiLevel: 4 }),
    };
  }

  it('finalize: a nota de acompanhamento ignora a aula arquivada', async () => {
    const { enrollment, cookie, expected } = await trackingScenario('ASSESSING');

    const res = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: false })
      .expect(200);

    expect(finalizeResultSchema.parse(res.body).breakdown.tracking).toBe(expected);
  });

  it('issueCertificate: totalLessons, concluídas e média de IA só olham aulas ativas', async () => {
    const { enrollment, expected } = await trackingScenario('APPROVED');
    await prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: 'APPROVED' } });
    const privateKeyPem = generateKeyPairSync('ed25519')
      .privateKey.export({ type: 'pkcs8', format: 'pem' })
      .toString();

    const cert = await prisma.$transaction((tx) =>
      issueCertificate(tx, enrollment.id, { privateKeyPem, keyId: 'archive-test-key' }),
    );

    expect((cert.scoreBreakdown as { tracking: number }).tracking).toBe(expected);
  });
});
