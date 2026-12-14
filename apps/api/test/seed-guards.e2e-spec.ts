import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runSeed } from '../src/seed/run-seed';
import type { ContentService, LoadedTrail } from '../src/content/content.service';
import { createUser, disconnectTestPrisma, getTestPrisma, resetDb } from './factories';

const question = (i: number) => ({
  key: `q-${i}`,
  moduleKey: 'fundamentos',
  difficulty: 'EASY' as const,
  statement: `Questão ${i} sobre engenharia de software?`,
  options: ['A', 'B', 'C', 'D'],
  answer: 0,
  source: 'HUMAN' as const,
  reviewed: true,
});

const contentWith = (questions: LoadedTrail['questions']): ContentService =>
  ({
    listTrailSlugs: () => ['full-stack-engineer'] as const,
    loadTrail: () =>
      ({
        manifest: {
          slug: 'full-stack-engineer',
          name: 'Full Stack',
          description: 'Teste',
          modules: [
            {
              key: 'fundamentos',
              title: 'Fundamentos',
              position: 1,
              lessons: [
                { key: 'a', title: 'Aula a', type: 'TEXT', durationSec: 600, file: 'aulas/a.md' },
              ],
            },
          ],
        },
        lessons: { a: '# A\n' },
        questions,
      }) as unknown as LoadedTrail,
  }) as unknown as ContentService;

describe('seed: proteções para rodar no pré-deploy', () => {
  beforeEach(async () => {
    await resetDb();
  });
  afterAll(async () => {
    await disconnectTestPrisma();
  });

  describe('conflito de e-mail do admin', () => {
    it("modo 'warn' não promove, não lança e avisa sem o e-mail", async () => {
      const prisma = getTestPrisma();
      const student = await createUser({ role: 'STUDENT' });
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        await expect(
          runSeed({
            prisma,
            content: contentWith({ questions: [] }),
            adminEmail: student.email,
            adminPassword: 'senha-admin-teste',
            adminConflict: 'warn',
          }),
        ).resolves.toBeUndefined();
        const logged = errSpy.mock.calls.flat().join(' ');
        expect(logged).toContain('STUDENT');
        expect(logged).not.toContain(student.email);
      } finally {
        errSpy.mockRestore();
      }
      expect((await prisma.user.findUniqueOrThrow({ where: { id: student.id } })).role).toBe(
        'STUDENT',
      );
    });

    it("modo padrão lança sem o e-mail na mensagem", async () => {
      const prisma = getTestPrisma();
      const student = await createUser({ role: 'STUDENT' });
      const err = await runSeed({
        prisma,
        content: contentWith({ questions: [] }),
        adminEmail: student.email,
        adminPassword: 'senha-admin-teste',
      }).catch((e: unknown) => e as Error);
      expect((err as Error).message).toMatch(/não é permitido promovê-lo a ADMIN/i);
      expect((err as Error).message).not.toContain(student.email);
    });
  });

  describe('senha do admin', () => {
    it.each(['curta', 'x'.repeat(129)])('senha fora do schema do cadastro falha, mesmo em warn', async (pwd) => {
      const prisma = getTestPrisma();
      const err = await runSeed({
        prisma,
        content: contentWith({ questions: [] }),
        adminEmail: 'admin@example.test',
        adminPassword: pwd,
        adminConflict: 'warn',
      }).catch((e: unknown) => e as Error);
      expect((err as Error).message).toMatch(/SEED_ADMIN_PASSWORD/);
      expect((err as Error).message).not.toContain(pwd);
      expect(await prisma.user.count()).toBe(0);
    });
  });

  describe('trava contra trilha que ficaria sem questões revisadas', () => {
    it('lança com o slug e não rebaixa nada (rollback)', async () => {
      const prisma = getTestPrisma();
      await runSeed({
        prisma,
        content: contentWith({ questions: [question(1), question(2)] }),
        adminPassword: '',
      });
      expect(await prisma.question.count({ where: { reviewed: true } })).toBe(2);

      for (const empty of [null, { questions: [] }, { questions: [{ ...question(1), reviewed: false }] }]) {
        await expect(
          runSeed({ prisma, content: contentWith(empty as LoadedTrail['questions']), adminPassword: '' }),
        ).rejects.toThrow(/full-stack-engineer/);
        expect(await prisma.question.count({ where: { reviewed: true } })).toBe(2);
      }
    });

    it('trilha nova sem questões no banco nem no conteúdo segue ok', async () => {
      const prisma = getTestPrisma();
      await runSeed({ prisma, content: contentWith(null), adminPassword: '' });
      expect(await prisma.trail.count()).toBe(1);
      expect(await prisma.question.count()).toBe(0);
    });
  });
});
