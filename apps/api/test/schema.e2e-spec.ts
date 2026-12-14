import argon2 from 'argon2';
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

  it('existe em pg_indexes com cláusula WHERE contendo todos os status ativos', async () => {
    const prisma = getTestPrisma();
    const rows = await prisma.$queryRaw<Array<{ indexname: string; indexdef: string }>>`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = current_schema()
        AND indexname = 'one_active_enrollment'
    `;

    expect(rows).toHaveLength(1);
    const def = rows[0]!.indexdef;
    expect(def).toContain('WHERE');
    for (const status of ['IN_PROGRESS', 'ASSESSING', 'APPROVED', 'CERTIFIED']) {
      expect(def).toContain(status);
    }
  });

  it('impede exclusão física de User que possui Enrollment (onDelete: Restrict → P2003)', async () => {
    const prisma = getTestPrisma();
    const user = await createUser();
    await createEnrollment({ userId: user.id, trail: 'full-stack-engineer' });

    await expect(prisma.user.delete({ where: { id: user.id } })).rejects.toMatchObject({
      code: 'P2003',
    });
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
      videoGuides: {},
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

  it('rebaixa para reviewed: false questões que deixam de ser reviewed: true ou somem do JSON', async () => {
    const prisma = getTestPrisma();

    const baseManifest: LoadedTrail['manifest'] = {
      slug: 'full-stack-engineer',
      name: 'Full Stack Engineer',
      description: 'Trilha de teste para rebaixamento de questões',
      modules: [
        {
          key: 'fundamentos',
          title: 'Fundamentos',
          position: 1,
          lessons: [
            { key: 'fund-1', title: 'Aula 1', type: 'TEXT', durationSec: 600, file: 'aulas/fund-1.md' },
          ],
        },
      ],
    };

    const initialTrail: LoadedTrail = {
      manifest: baseManifest,
      lessons: {},
      videoGuides: {},
      questions: {
        questions: [
          {
            key: 'q-keep',
            moduleKey: 'fundamentos',
            difficulty: 'EASY',
            statement: 'Questão mantida revisada.',
            options: ['A', 'B', 'C', 'D'],
            answer: 0,
            source: 'HUMAN',
            reviewed: true,
          },
          {
            key: 'q-unreviewed-later',
            moduleKey: 'fundamentos',
            difficulty: 'MEDIUM',
            statement: 'Questão que volta para reviewed: false.',
            options: ['A', 'B', 'C', 'D'],
            answer: 1,
            source: 'HUMAN',
            reviewed: true,
          },
          {
            key: 'q-removed-later',
            moduleKey: 'fundamentos',
            difficulty: 'HARD',
            statement: 'Questão que será removida do JSON.',
            options: ['A', 'B', 'C', 'D'],
            answer: 2,
            source: 'HUMAN',
            reviewed: true,
          },
        ],
      },
    };

    const updatedTrail: LoadedTrail = {
      manifest: baseManifest,
      lessons: {},
      videoGuides: {},
      questions: {
        questions: [
          initialTrail.questions!.questions[0]!,
          {
            ...initialTrail.questions!.questions[1]!,
            reviewed: false,
          },
        ],
      },
    };

    let current = initialTrail;
    const fakeContent = {
      listTrailSlugs: () => ['full-stack-engineer'] as const,
      loadTrail: () => current,
    } as unknown as ContentService;

    await runSeed({ prisma, content: fakeContent, adminPassword: '' });

    current = updatedTrail;
    await runSeed({ prisma, content: fakeContent, adminPassword: '' });

    const byKey = new Map(
      (await prisma.question.findMany({ orderBy: { key: 'asc' } })).map((q) => [q.key, q.reviewed]),
    );

    expect(byKey.get('full-stack-engineer:q-keep')).toBe(true);
    expect(byKey.get('full-stack-engineer:q-unreviewed-later')).toBe(false);
    expect(byKey.get('full-stack-engineer:q-removed-later')).toBe(false);
  });

  it('arquiva (não apaga) aulas e módulos que saíram do trail.json ao rodar o seed novamente', async () => {
    const prisma = getTestPrisma();

    const initialTrail: LoadedTrail = {
      manifest: {
        slug: 'full-stack-engineer',
        name: 'Full Stack Engineer',
        description: 'Trilha de teste para remoção de módulos/aulas',
        modules: [
          {
            key: 'fundamentos',
            title: 'Fundamentos',
            position: 1,
            lessons: [
              { key: 'fund-1', title: 'Aula 1', type: 'TEXT', durationSec: 600, file: 'aulas/fund-1.md' },
              { key: 'fund-2', title: 'Aula 2', type: 'TEXT', durationSec: 600, file: 'aulas/fund-2.md' },
            ],
          },
          {
            key: 'nivel-1',
            title: 'Nível 1',
            position: 2,
            unlockMinScore: 3,
            lessons: [
              { key: 'n1-1', title: 'Aula 3', type: 'TEXT', durationSec: 600, file: 'aulas/n1-1.md' },
            ],
          },
        ],
      },
      lessons: {},
      videoGuides: {},
      questions: null,
    };

    const updatedTrail: LoadedTrail = {
      manifest: {
        slug: 'full-stack-engineer',
        name: 'Full Stack Engineer',
        description: 'Trilha de teste para remoção de módulos/aulas',
        modules: [
          {
            key: 'fundamentos',
            title: 'Fundamentos',
            position: 1,
            lessons: [
              { key: 'fund-1', title: 'Aula 1', type: 'TEXT', durationSec: 600, file: 'aulas/fund-1.md' },
            ],
          },
        ],
      },
      lessons: {},
      videoGuides: {},
      questions: null,
    };

    let current = initialTrail;
    const fakeContent = {
      listTrailSlugs: () => ['full-stack-engineer'] as const,
      loadTrail: () => current,
    } as unknown as ContentService;

    await runSeed({ prisma, content: fakeContent, adminPassword: '' });
    expect(await prisma.module.count()).toBe(2);
    expect(await prisma.lesson.count()).toBe(3);

    current = updatedTrail;
    await runSeed({ prisma, content: fakeContent, adminPassword: '' });

    // ADR 0023: continuam no banco, só arquivados (a trilha atual é o que tem archivedAt nulo).
    expect(await prisma.module.count()).toBe(2);
    expect(await prisma.lesson.count()).toBe(3);
    const modules = await prisma.module.findMany({ where: { archivedAt: null } });
    const lessons = await prisma.lesson.findMany({ where: { archivedAt: null } });
    expect(modules.map((m) => m.key)).toEqual(['full-stack-engineer:fundamentos']);
    expect(lessons.map((l) => l.key)).toEqual(['full-stack-engineer:fund-1']);
  });
});

describe('seed: usuário admin', () => {
  const emptyContent = {
    listTrailSlugs: () => [] as const,
    loadTrail: () => {
      throw new Error('não deveria carregar trilhas');
    },
  } as unknown as ContentService;

  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('cria admin preservando espaços na senha (sem .trim()) e mantém idempotente se já for ADMIN', async () => {
    const prisma = getTestPrisma();
    const rawPassword = '  senha-com-espacos  ';

    await runSeed({
      prisma,
      content: emptyContent,
      adminEmail: 'Admin@Example.Test',
      adminPassword: rawPassword,
    });

    const created = await prisma.user.findUniqueOrThrow({
      where: { email: 'admin@example.test' },
    });
    expect(created.role).toBe('ADMIN');
    expect(await argon2.verify(created.passwordHash, rawPassword)).toBe(true);
    expect(await argon2.verify(created.passwordHash, rawPassword.trim())).toBe(false);

    // Rodar novamente com outra senha não sobrescreve nem falha quando já é ADMIN
    await runSeed({
      prisma,
      content: emptyContent,
      adminEmail: 'admin@example.test',
      adminPassword: 'outra-senha-qualquer',
    });

    const afterSecondRun = await prisma.user.findUniqueOrThrow({
      where: { email: 'admin@example.test' },
    });
    expect(afterSecondRun.role).toBe('ADMIN');
    expect(afterSecondRun.passwordHash).toBe(created.passwordHash);
  });

  it('nunca promove um aluno existente a ADMIN e falha com erro claro', async () => {
    const prisma = getTestPrisma();
    const student = await createUser({ role: 'STUDENT' });

    await expect(
      runSeed({
        prisma,
        content: emptyContent,
        adminEmail: student.email,
        adminPassword: 'senha-admin-teste',
      }),
    ).rejects.toThrow(/não é permitido promovê-lo a ADMIN/i);

    const unchanged = await prisma.user.findUniqueOrThrow({
      where: { id: student.id },
    });
    expect(unchanged.role).toBe('STUDENT');
  });
});
