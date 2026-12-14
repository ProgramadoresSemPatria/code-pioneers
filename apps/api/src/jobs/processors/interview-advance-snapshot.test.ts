import { describe, expect, it, vi } from 'vitest';
import type { GithubClient } from '../../assessments/github.client';
import type { ContentService } from '../../content/content.service';
import type { PrismaClient } from '../../prisma/prisma';
import { AiService } from '../ai/ai.service';
import { createInterviewAdvance } from './interview-advance';

const SHA = '0123456789abcdef0123456789abcdef01234567';
const RUBRICA_MD = ['## Foco da entrevista', 'Investigar arquitetura.'].join('\n');
const SNAP = { sha: SHA, files: [{ path: 'src/snap.ts', content: 'export const SNAP_MARK = 1;' }] };

function setup(opts: { codeSnapshot?: unknown; githubDown?: boolean; commitSha?: string } = {}) {
  const state = { codeSnapshot: (opts.codeSnapshot ?? null) as unknown, status: 'AWAITING_AI' };
  const turns: { speaker: string }[] = [];
  const practicalUpdate = vi.fn((args: { data: { codeSnapshot: unknown } }) => {
    state.codeSnapshot = args.data.codeSnapshot;
    return Promise.resolve({});
  });
  const updateMany = vi.fn(() => Promise.resolve({ count: 1 }));
  const tx = { assessment: { updateMany }, interviewTurn: { create: vi.fn((a: { data: { speaker: string } }) => turns.push(a.data)) } };
  const prisma = {
    assessment: {
      findUnique: vi.fn(() =>
        Promise.resolve({
          id: 'asm-int-1',
          enrollmentId: 'enr-1',
          type: 'INTERVIEW',
          status: state.status,
          aiModel: null,
          interviewTurns: [],
          enrollment: {
            status: 'ASSESSING',
            trail: { slug: 'full-stack-engineer', name: 'Full Stack Engineer' },
            assessments: [
              {
                practicalSubmission: {
                  assessmentId: 'asm-prac-1',
                  repoUrl: 'https://github.com/example/practical-solution',
                  commitSha: opts.commitSha ?? SHA,
                  aiReview: { decisionPoints: ['x'] },
                  codeSnapshot: state.codeSnapshot,
                },
              },
            ],
          },
        }),
      ),
      updateMany,
    },
    practicalSubmission: { update: practicalUpdate },
    $transaction: vi.fn((fn: (c: typeof tx) => Promise<unknown>) => fn(tx)),
  } as unknown as PrismaClient;

  const tree = opts.githubDown
    ? vi.fn().mockRejectedValue(new Error('GitHub fora do ar'))
    : vi.fn().mockResolvedValue([{ path: 'src/live.ts', size: 10 }]);
  const file = vi.fn().mockResolvedValue('export const LIVE_MARK = 1;');
  const github = { tree, file } as unknown as GithubClient;
  const content = {
    loadChallenge: vi.fn().mockReturnValue({ desafio: 'E', rubrica: RUBRICA_MD, amostras: [] }),
  } as unknown as ContentService;
  const ai = new AiService({ mode: 'mock', model: 'mock' });
  const runSpy = vi.spyOn(ai, 'run');
  const advance = createInterviewAdvance({ prisma, ai, content, github });
  const submission = () => (runSpy.mock.calls[0]?.[1] as { submission: string }).submission;
  return { advance, tree, file, practicalUpdate, state, turns, submission };
}

describe('interview.advance: snapshot do código do prático (#46)', () => {
  it('sem snapshot: baixa uma vez, grava { sha, files } e usa o conteúdo', async () => {
    const t = setup();
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.tree).toHaveBeenCalledTimes(1);
    expect(t.practicalUpdate).toHaveBeenCalledWith({
      where: { assessmentId: 'asm-prac-1' },
      data: { codeSnapshot: { sha: SHA, files: [{ path: 'src/live.ts', content: 'export const LIVE_MARK = 1;' }] } },
    });
    expect(t.submission()).toContain('LIVE_MARK');
  });

  it('2ª rodada com snapshot do mesmo sha: não chama o GitHub nem regrava', async () => {
    const t = setup({ codeSnapshot: SNAP });
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.tree).not.toHaveBeenCalled();
    expect(t.file).not.toHaveBeenCalled();
    expect(t.practicalUpdate).not.toHaveBeenCalled();
    expect(t.submission()).toContain('SNAP_MARK');
    expect(t.turns).toHaveLength(1);
  });

  it('sha diferente: rebaixa e substitui o snapshot', async () => {
    const t = setup({ codeSnapshot: { ...SNAP, sha: 'f'.repeat(40) } });
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.tree).toHaveBeenCalledTimes(1);
    expect(t.practicalUpdate).toHaveBeenCalledTimes(1);
    expect((t.state.codeSnapshot as { sha: string }).sha).toBe(SHA);
    expect(t.submission()).not.toContain('SNAP_MARK');
  });

  it('snapshot corrompido: rebaixa como se estivesse ausente', async () => {
    const t = setup({ codeSnapshot: { sha: SHA, files: 'lixo' } });
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.tree).toHaveBeenCalledTimes(1);
    expect(t.submission()).toContain('LIVE_MARK');
    expect((t.state.codeSnapshot as { files: unknown[] }).files).toHaveLength(1);
  });

  it('GitHub fora do ar com snapshot válido: a entrevista segue', async () => {
    const t = setup({ codeSnapshot: SNAP, githubDown: true });
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.turns).toHaveLength(1);
    expect(t.submission()).toContain('SNAP_MARK');
  });

  it('GitHub fora do ar sem snapshot: o job falha (a fila tenta de novo)', async () => {
    const t = setup({ githubDown: true });
    await expect(t.advance({ assessmentId: 'asm-int-1' })).rejects.toThrow();
  });

  it('falha ao gravar o snapshot não derruba a entrevista', async () => {
    const t = setup();
    t.practicalUpdate.mockRejectedValueOnce(new Error('db'));
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.turns).toHaveLength(1);
  });
});
