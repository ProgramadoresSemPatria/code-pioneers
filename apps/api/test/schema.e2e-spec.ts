import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { runSeed } from '../prisma/seed/index';
import type { ContentService, LoadedTrail } from '../src/content/content.service';
import {
  createEnrollment,
  createUser,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

describe('schema: índice parcial one_active_enrollment', () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it.each(['IN_PROGRESS', 'ASSESSING', 'APPROVED', 'CERTIFIED'] as const)(
    'segunda matrícula ativa quando já existe matrícula %s falha com P2002',
    async (activeStatus) => {
      const user = await createUser();
      await createEnrollment({
        userId: user.id,
        trail: 'full-stack-engineer',
        status: activeStatus,
      });

      await expect(
        createEnrollment({
          userId: user.id,
          trail: 'ai-engineer',
          status: 'IN_PROGRESS',
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
    },
  );

  it('matrícula FAILED não bloqueia uma nova matrícula ativa', async () => {
    const user = await createUser();
    const failed = await createEnrollment({
      userId: user.id,
      trail: 'full-stack-engineer',
      status: 'FAILED',
    });

    const next = await createEnrollment({
      userId: user.id,
      trail: 'ai-engineer',
      status: 'IN_PROGRESS',
    });

    expect(failed.status).toBe('FAILED');
    expect(next.status).toBe('IN_PROGRESS');
    expect(next.userId).toBe(user.id);
  });
});

describe('seed: trilhas, módulos, aulas e questões', () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('cria 3 trilhas e 18 aulas (6 por trilha: Fundamentos + Nível 1) e é idempotente ao rodar 2x', async () => {
    const prisma = getTestPrisma();

    await runSeed({ prisma, adminPassword: '' });

    expect(await prisma.trail.count()).toBe(3);
    expect(await prisma.module.count()).toBe(6);
    expect(await prisma.lesson.count()).toBe(18);

    for (const slug of ['full-stack-engineer', 'ai-engineer', 'data-engineer']) {
      expect(await prisma.lesson.count({ where: { module: { trail: { slug } } } })).toBe(6);
    }

    // Segunda execução não duplica nada
    await runSeed({ prisma, adminPassword: '' });

    expect(await prisma.trail.count()).toBe(3);
    expect(await prisma.module.count()).toBe(6);
    expect(await prisma.lesson.count()).toBe(18);
  });

  it('configura Nível 1 com unlockRequiresModuleId apontando para Fundamentos e unlockMinScore = 3', async () => {
    const prisma = getTestPrisma();

    await runSeed({ prisma, adminPassword: '' });

    for (const slug of ['full-stack-engineer', 'ai-engineer', 'data-engineer']) {
      const modules = await prisma.module.findMany({
        where: { trail: { slug } },
        orderBy: { position: 'asc' },
      });

      expect(modules).toHaveLength(2);
      const [fundamentos, nivel1] = modules;
      expect(fundamentos!.title).toBe('Fundamentos');
      expect(fundamentos!.unlockRequiresModuleId).toBeNull();
      expect(nivel1!.title).toBe('Nível 1');
      expect(nivel1!.unlockRequiresModuleId).toBe(fundamentos!.id);
      expect(nivel1!.unlockMinScore).toBe(3);
    }
  });

  it('carrega apenas questões com reviewed: true', async () => {
    const prisma = getTestPrisma();

    const loadedTrail: LoadedTrail = {
      manifest: {
        slug: 'full-stack-engineer',
        name: 'Full Stack Engineer',
        description: 'Trilha de teste para questões',
        modules: [
          {
            key: 'fundamentos',
            title: 'Fundamentos',
            position: 1,
            lessons: [
              { key: 'fund-1', title: 'Aula 1', type: 'TEXT', durationSec: 600, file: 'aulas/fund-1.md' },
              { key: 'fund-2', title: 'Aula 2', type: 'TEXT', durationSec: 600, file: 'aulas/fund-2.md' },
              { key: 'fund-3', title: 'Aula 3', type: 'TEXT', durationSec: 600, file: 'aulas/fund-3.md' },
            ],
          },
          {
            key: 'nivel-1',
            title: 'Nível 1',
            position: 2,
            unlockMinScore: 3,
            lessons: [
              { key: 'n1-1', title: 'Aula 4', type: 'TEXT', durationSec: 600, file: 'aulas/n1-1.md' },
              { key: 'n1-2', title: 'Aula 5', type: 'TEXT', durationSec: 600, file: 'aulas/n1-2.md' },
              { key: 'n1-3', title: 'Aula 6', type: 'TEXT', durationSec: 600, file: 'aulas/n1-3.md' },
            ],
          },
        ],
      },
      lessons: {},
      questions: {
        questions: [
          {
            key: 'q-reviewed',
            moduleKey: 'fundamentos',
            difficulty: 'EASY',
            statement: 'Qual método HTTP é idempotente por definição?',
            options: ['POST', 'PUT', 'PATCH', 'CONNECT'],
            answer: 1,
            source: 'HUMAN',
            reviewed: true,
          },
          {
            key: 'q-unreviewed',
            moduleKey: 'fundamentos',
            difficulty: 'MEDIUM',
            statement: 'Questão gerada por IA ainda aguardando revisão humana.',
            options: ['A', 'B', 'C', 'D'],
            answer: 0,
            source: 'AI',
            reviewed: false,
          },
        ],
      },
    };

    const fakeContent = {
      listTrailSlugs: () => ['full-stack-engineer'] as const,
      loadTrail: () => loadedTrail,
    } as unknown as ContentService;

    await runSeed({ prisma, content: fakeContent, adminPassword: '' });

    const questions = await prisma.question.findMany();
    expect(questions).toHaveLength(1);
    expect(questions[0]!.key).toBe('full-stack-engineer:q-reviewed');
    expect(questions[0]!.reviewed).toBe(true);
  });
});
