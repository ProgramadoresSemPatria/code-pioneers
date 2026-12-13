import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { runSeed } from '../src/seed/run-seed';
import { disconnectTestPrisma, getTestPrisma, resetDb } from './factories';

// O seed roda a cada deploy (pré-deploy do Railway): rodar de novo não pode duplicar nada.
describe('seed compilado (src/seed/run-seed): idempotência', () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  const counts = async () => {
    const prisma = getTestPrisma();
    return {
      trails: await prisma.trail.count(),
      modules: await prisma.module.count(),
      lessons: await prisma.lesson.count(),
      questions: await prisma.question.count(),
      archivedLessons: await prisma.lesson.count({ where: { archivedAt: { not: null } } }),
    };
  };

  it('rodar duas vezes mantém as mesmas contagens de trilha, módulo, aula e questão', async () => {
    const prisma = getTestPrisma();

    await runSeed({ prisma, adminPassword: '' });
    const first = await counts();
    expect(first.trails).toBe(3);
    expect(first.lessons).toBeGreaterThan(0);

    await runSeed({ prisma, adminPassword: '' });
    expect(await counts()).toEqual(first);
    expect(first.archivedLessons).toBe(0);
  });
});
