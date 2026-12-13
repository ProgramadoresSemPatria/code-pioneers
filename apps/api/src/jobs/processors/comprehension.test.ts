import { describe, expect, it, vi } from 'vitest';
import type { CheckStatus, EnrollmentStatus } from '@cp/shared/transitions';
import type { ContentService } from '../../content/content.service';
import type { PrismaClient } from '../../prisma/prisma';
import { AiConfigError, AiService } from '../ai/ai.service';
import { createComprehensionProcessor } from './comprehension';

const MD = [
  '## Objetivo',
  'Entender HTTP.',
  '',
  '## Explique com suas palavras',
  'Pergunta ao aluno.',
  '',
  '## Resumo para a IA',
  'RESUMO_SECRETO_DA_AULA',
].join('\n');

type Row = { status: CheckStatus; aiLevel: number | null; aiFeedback: string | null };
type Where = { id: string; status: CheckStatus; enrollment?: { status: { in: readonly string[] } } };

function setup(
  opts: { status?: CheckStatus; markdown?: string | undefined; enrollmentStatus?: EnrollmentStatus; archived?: 'lesson' | 'module' } = {},
) {
  const row: Row = { status: opts.status ?? 'PENDING', aiLevel: null, aiFeedback: null };
  const enrollment = { status: opts.enrollmentStatus ?? 'IN_PROGRESS' };
  const findUnique = vi.fn(() =>
    Promise.resolve({
      status: row.status,
      enrollmentId: 'e1',
      enrollment: { status: enrollment.status },
      responseText: 'minha explicação com as próprias palavras sobre HTTP e REST',
      lesson: {
        key: 'full-stack-engineer:fund-1',
        title: 'HTTP e REST',
        archivedAt: opts.archived === 'lesson' ? new Date() : null,
        module: { archivedAt: opts.archived === 'module' ? new Date() : null, trail: { slug: 'full-stack-engineer' } },
      },
    }),
  );
  const updateMany = vi.fn(
    (args: { where: Where; data: Partial<Row> }) => {
      if (row.status !== args.where.status) return Promise.resolve({ count: 0 });
      if (args.where.enrollment && !args.where.enrollment.status.in.includes(enrollment.status)) {
        return Promise.resolve({ count: 0 });
      }
      Object.assign(row, args.data);
      return Promise.resolve({ count: 1 });
    },
  );
  // O DONE roda numa transação com `SELECT ... FOR SHARE` na matrícula (issue #35); aqui a trava é um no-op.
  const queryRaw = vi.fn(() => Promise.resolve([]));
  const prisma: Record<string, unknown> = { comprehensionCheck: { findUnique, updateMany }, $queryRaw: queryRaw };
  prisma.$transaction = (fn: (tx: unknown) => unknown) => Promise.resolve(fn(prisma));
  const lessons: Record<string, string> =
    'markdown' in opts && opts.markdown === undefined ? {} : { 'fund-1': opts.markdown ?? MD };
  const loadTrail = vi.fn(() => ({ lessons }));
  const content = { loadTrail } as unknown as ContentService;
  const ai = new AiService({ mode: 'mock', model: 'mock' });
  const run = vi.spyOn(ai, 'run');
  return { row, enrollment, prisma: prisma as unknown as PrismaClient, queryRaw, content, ai, run, findUnique, updateMany, loadTrail };
}

describe('createComprehensionProcessor', () => {
  it('em mock grava DONE com o aiLevel e o feedback da fixture (level 4)', async () => {
    const t = setup();
    await createComprehensionProcessor(t)({ checkId: 'c1' });
    expect(t.row).toMatchObject({ status: 'DONE', aiLevel: 4 });
    expect(t.row.aiFeedback).toContain('Boa explicação');
  });

  it('o DONE trava a matrícula com FOR SHARE antes de gravar (issue #35)', async () => {
    const t = setup();
    await createComprehensionProcessor(t)({ checkId: 'c1' });
    expect(t.queryRaw).toHaveBeenCalledTimes(1);
    const sql = (t.queryRaw.mock.calls[0] as unknown as [TemplateStringsArray])[0].join('?');
    expect(sql).toContain('FOR SHARE');
  });

  it('envia só o título e o "Resumo para a IA" como contexto; a explicação do aluno vai como submissão', async () => {
    const t = setup();
    await createComprehensionProcessor(t)({ checkId: 'c1' });
    expect(t.loadTrail).toHaveBeenCalledWith('full-stack-engineer');
    const [task, input] = t.run.mock.calls[0]!;
    expect(task).toBe('comprehension');
    expect(input.system).toEqual({ lessonTitle: 'HTTP e REST', lessonContent: 'RESUMO_SECRETO_DA_AULA' });
    expect(input.submission).toContain('minha explicação');
  });

  it('check que não está mais PENDING é ignorado (não chama a IA nem grava)', async () => {
    for (const status of ['DONE', 'FAILED_AI'] as const) {
      const t = setup({ status });
      await createComprehensionProcessor(t)({ checkId: 'c1' });
      expect(t.run).not.toHaveBeenCalled();
      expect(t.updateMany).not.toHaveBeenCalled();
      expect(t.row.status).toBe(status);
    }
  });

  it('se o check mudou durante a chamada à IA, não sobrescreve', async () => {
    const t = setup();
    t.run.mockImplementationOnce(() => {
      t.row.status = 'FAILED_AI';
      return Promise.resolve({ data: { level: 4, feedback: 'ok' }, model: 'mock', rubricVersion: 'comprehension.v1' });
    });
    await createComprehensionProcessor(t)({ checkId: 'c1' });
    expect(t.row.status).toBe('FAILED_AI');
    expect(t.row.aiLevel).toBeNull();
  });

  it('aula sem markdown em disco é erro de configuração (AiConfigError)', async () => {
    const t = setup({ markdown: undefined });
    await expect(createComprehensionProcessor(t)({ checkId: 'c1' })).rejects.toBeInstanceOf(AiConfigError);
    expect(t.run).not.toHaveBeenCalled();
  });

  it('matrícula já finalizada (APPROVED/CERTIFIED/FAILED/REVOKED): marca FAILED_AI sem chamar a IA', async () => {
    for (const enrollmentStatus of ['APPROVED', 'CERTIFIED', 'FAILED', 'REVOKED'] as const) {
      const t = setup({ enrollmentStatus });
      await createComprehensionProcessor(t)({ checkId: 'c1' });
      expect(t.run).not.toHaveBeenCalled();
      expect(t.row).toMatchObject({ status: 'FAILED_AI', aiLevel: null });
    }
  });

  it('matrícula em ASSESSING ainda é avaliada', async () => {
    const t = setup({ enrollmentStatus: 'ASSESSING' });
    await createComprehensionProcessor(t)({ checkId: 'c1' });
    expect(t.row).toMatchObject({ status: 'DONE', aiLevel: 4 });
  });

  it.each(['lesson', 'module'] as const)(
    'aula arquivada (%s, ADR 0023): marca FAILED_AI sem chamar a IA nem ler o conteúdo',
    async (archived) => {
      const t = setup({ archived });
      await createComprehensionProcessor(t)({ checkId: 'c1' });
      expect(t.row).toMatchObject({ status: 'FAILED_AI', aiLevel: null });
      expect(t.run).not.toHaveBeenCalled();
      expect(t.loadTrail).not.toHaveBeenCalled();
    },
  );

  it('matrícula finalizada durante a chamada à IA: não grava DONE (vira FAILED_AI)', async () => {
    const t = setup();
    t.run.mockImplementationOnce(() => {
      t.enrollment.status = 'APPROVED';
      return Promise.resolve({ data: { level: 4, feedback: 'ok' }, model: 'mock', rubricVersion: 'comprehension.v1' });
    });
    await createComprehensionProcessor(t)({ checkId: 'c1' });
    expect(t.row).toMatchObject({ status: 'FAILED_AI', aiLevel: null });
  });
});
