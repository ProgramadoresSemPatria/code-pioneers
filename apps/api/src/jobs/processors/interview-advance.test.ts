import { describe, expect, it, vi } from 'vitest';
import { INTERVIEW_TURNS } from '@cp/shared/queues';
import type { AssessmentStatus, EnrollmentStatus } from '@cp/shared/transitions';
import type { GithubClient } from '../../assessments/github.client';
import type { ContentService } from '../../content/content.service';
import type { PrismaClient } from '../../prisma/prisma';
import { AiOutputError, AiService } from '../ai/ai.service';
import { createInterviewAdvance } from './interview-advance';

interface TurnRow {
  id: string;
  assessmentId: string;
  turnNo: number;
  speaker: 'AI' | 'CANDIDATE';
  text: string;
  rubricScores: unknown;
}

interface IntegrityRow {
  enrollmentId: string;
  assessmentId: string;
  type: string;
  severity: string;
  payload: Record<string, unknown>;
}

const RUBRICA_MD = [
  '## architecture',
  '0/3/5',
  '',
  '## Foco da entrevista',
  'Investigar arquitetura, segurança e escala do projeto entregue.',
].join('\n');

function setup(
  opts: {
    status?: AssessmentStatus;
    enrollmentStatus?: EnrollmentStatus;
    consistencyFlag?: boolean;
    aiMode?: 'mock' | 'live';
    aiModel?: string;
    initialAiModel?: string | null;
  } = {},
) {
  const assessment = {
    id: 'asm-int-1',
    enrollmentId: 'enr-1',
    type: 'INTERVIEW' as const,
    status: opts.status ?? 'AWAITING_AI',
    score: null as number | null,
    rubricVersion: null as string | null,
    aiModel: opts.initialAiModel ?? null,
    finishedAt: null as Date | null,
  };
  const enrollmentStatus: EnrollmentStatus = opts.enrollmentStatus ?? 'ASSESSING';
  const turns: TurnRow[] = [];
  const integrityEvents: IntegrityRow[] = [];

  const assessmentFindUnique = vi.fn(() =>
    Promise.resolve({
      id: assessment.id,
      enrollmentId: assessment.enrollmentId,
      type: assessment.type,
      status: assessment.status,
      aiModel: assessment.aiModel,
      interviewTurns: [...turns].sort((a, b) => a.turnNo - b.turnNo),
      enrollment: {
        status: enrollmentStatus,
        trail: { slug: 'full-stack-engineer', name: 'Full Stack Engineer' },
        assessments: [
          {
            type: 'PRACTICAL',
            practicalSubmission: {
              repoUrl: 'https://github.com/example/practical-solution',
              commitSha: '0123456789abcdef0123456789abcdef01234567',
              aiReview: {
                decisionPoints: ['Uso de índice parcial no Postgres'],
              },
            },
          },
        ],
      },
    }),
  );

  const assessmentUpdateMany = vi.fn(
    (args: { where: { id: string; status: AssessmentStatus }; data: Partial<typeof assessment> }) => {
      if (assessment.id !== args.where.id || assessment.status !== args.where.status) {
        return Promise.resolve({ count: 0 });
      }
      Object.assign(assessment, args.data);
      return Promise.resolve({ count: 1 });
    },
  );

  const turnCreate = vi.fn((args: { data: Omit<TurnRow, 'id' | 'rubricScores'> }) => {
    const row: TurnRow = {
      id: `turn-${args.data.turnNo}`,
      ...args.data,
      rubricScores: null,
    };
    turns.push(row);
    return Promise.resolve(row);
  });

  const turnUpdateMany = vi.fn(
    (args: { where: { id: string; rubricScores?: unknown }; data: { rubricScores: unknown } }) => {
      const target = turns.find((t) => t.id === args.where.id && t.rubricScores === null);
      if (!target) return Promise.resolve({ count: 0 });
      target.rubricScores = args.data.rubricScores;
      return Promise.resolve({ count: 1 });
    },
  );

  const integrityFindMany = vi.fn(() => Promise.resolve([...integrityEvents]));
  const integrityCreate = vi.fn((args: { data: IntegrityRow }) => {
    integrityEvents.push(args.data);
    return Promise.resolve(args.data);
  });

  const tx = {
    assessment: { updateMany: assessmentUpdateMany },
    interviewTurn: { create: turnCreate, updateMany: turnUpdateMany },
    integrityEvent: { findMany: integrityFindMany, create: integrityCreate },
  };

  const prisma = {
    assessment: { findUnique: assessmentFindUnique, updateMany: assessmentUpdateMany },
    interviewTurn: { create: turnCreate, updateMany: turnUpdateMany },
    integrityEvent: { findMany: integrityFindMany, create: integrityCreate },
    $transaction: vi.fn((fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
  } as unknown as PrismaClient;

  const github = {
    tree: vi.fn().mockResolvedValue([{ path: 'src/db/repository.ts', size: 120 }]),
    file: vi.fn().mockResolvedValue('export function save() { return true; }'),
  } as unknown as GithubClient;

  const content = {
    loadChallenge: vi.fn().mockReturnValue({ desafio: 'Enunciado', rubrica: RUBRICA_MD, amostras: [] }),
  } as unknown as ContentService;

  const ai = new AiService({ mode: opts.aiMode ?? 'mock', model: opts.aiModel ?? 'mock' });
  const origRun = ai.run.bind(ai);
  const runSpy = vi.spyOn(ai, 'run');
  if (opts.consistencyFlag) {
    runSpy.mockImplementation(async (task, input, schema) => {
      const res = await origRun(task, input, schema);
      if (task === 'interview-score') {
        return {
          ...res,
          data: {
            ...(res.data as Record<string, unknown>),
            consistencyFlag: true,
            note: 'Candidato contradisse a implementação de src/db/repository.ts.',
          },
        };
      }
      return res;
    });
  }

  const advance = createInterviewAdvance({ prisma, ai, content, github });

  return { assessment, turns, integrityEvents, github, content, runSpy, advance };
}

describe('createInterviewAdvance', () => {
  it('5 rodadas completas em mock terminam COMPLETED com score 28 (fixture 4/4/4) e 10 turnos alternados', async () => {
    const t = setup();

    // 1ª chamada (após start): gera pergunta 1
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.assessment.status).toBe('IN_PROGRESS');
    expect(t.turns).toHaveLength(1);
    expect(t.turns[0]).toMatchObject({ turnNo: 1, speaker: 'AI' });

    // 5 rodadas de resposta do candidato + avanço da IA
    for (let round = 1; round <= INTERVIEW_TURNS; round++) {
      t.turns.push({
        id: `cand-${round}`,
        assessmentId: 'asm-int-1',
        turnNo: t.turns.length + 1,
        speaker: 'CANDIDATE',
        text: `Resposta do candidato na rodada ${round}`,
        rubricScores: null,
      });
      t.assessment.status = 'AWAITING_AI';
      await t.advance({ assessmentId: 'asm-int-1' });
    }

    // Fixture tem mastery=4, codeConsistency=4, depth=4 → 12 × 5 = 60 / 75 × 35 = 28
    expect(t.assessment.status).toBe('COMPLETED');
    expect(t.assessment.score).toBe(28);
    expect(t.assessment.finishedAt).toBeInstanceOf(Date);
    expect(t.turns).toHaveLength(INTERVIEW_TURNS * 2);
    expect(t.turns.map((x) => x.speaker)).toEqual([
      'AI',
      'CANDIDATE',
      'AI',
      'CANDIDATE',
      'AI',
      'CANDIDATE',
      'AI',
      'CANDIDATE',
      'AI',
      'CANDIDATE',
    ]);
    expect(t.integrityEvents).toHaveLength(0);

    // Garante que apenas dados confiáveis vão no system prompt (sem dados do candidato/derivados)
    for (const [, input] of t.runSpy.mock.calls) {
      expect(input.system).not.toHaveProperty('question');
      expect(input.system).not.toHaveProperty('refersTo');
      expect(input.system).not.toHaveProperty('history');
      expect(input.system).not.toHaveProperty('codeContext');
      expect(input.system).not.toHaveProperty('decisionPoints');
    }
  });

  it('reexecutar o job em IN_PROGRESS ou COMPLETED é idempotente (não cria turno extra)', async () => {
    const t = setup();
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.turns).toHaveLength(1);
    expect(t.assessment.status).toBe('IN_PROGRESS');

    // Reexecução em IN_PROGRESS: não chama IA nem cria turno extra
    const callsBefore = t.runSpy.mock.calls.length;
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.turns).toHaveLength(1);
    expect(t.runSpy.mock.calls.length).toBe(callsBefore);

    // Reexecução em COMPLETED: também no-op
    t.assessment.status = 'COMPLETED';
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.turns).toHaveLength(1);
    expect(t.runSpy.mock.calls.length).toBe(callsBefore);
  });

  it('consistencyFlag true cria exatamente 1 IntegrityEvent (inconsistency, MED, { turnNo, note }) sem duplicar', async () => {
    const t = setup({ consistencyFlag: true });

    await t.advance({ assessmentId: 'asm-int-1' });
    t.turns.push({
      id: 'cand-1',
      assessmentId: 'asm-int-1',
      turnNo: 2,
      speaker: 'CANDIDATE',
      text: 'Resposta contraditória ao código.',
      rubricScores: null,
    });
    t.assessment.status = 'AWAITING_AI';

    await t.advance({ assessmentId: 'asm-int-1' });

    expect(t.integrityEvents).toHaveLength(1);
    expect(t.integrityEvents[0]).toEqual({
      enrollmentId: 'enr-1',
      assessmentId: 'asm-int-1',
      type: 'inconsistency',
      severity: 'MED',
      payload: {
        turnNo: 2,
        note: 'Candidato contradisse a implementação de src/db/repository.ts.',
      },
    });
    expect(t.assessment.status).toBe('IN_PROGRESS');
    expect(t.turns).toHaveLength(3);

    // Mesmo se um retry forçasse AWAITING_AI novamente com último turno AI, não duplica turno nem IntegrityEvent
    t.assessment.status = 'AWAITING_AI';
    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.integrityEvents).toHaveLength(1);
    expect(t.turns).toHaveLength(3);
    expect(t.assessment.status).toBe('IN_PROGRESS');
  });

  it('falha da IA propaga o erro sem gravar nota parcial (delegando FAILED_AI ao FailedAiStore)', async () => {
    const t = setup();
    t.runSpy.mockRejectedValueOnce(new AiOutputError('saída da IA fora do schema'));

    await expect(t.advance({ assessmentId: 'asm-int-1' })).rejects.toBeInstanceOf(AiOutputError);
    expect(t.assessment.score).toBeNull();
    expect(t.assessment.status).toBe('AWAITING_AI');
    expect(t.turns).toHaveLength(0);
  });

  it('matrícula em IN_PROGRESS avança normalmente e conclui (COMPLETED)', async () => {
    const t = setup({ enrollmentStatus: 'IN_PROGRESS' });

    await t.advance({ assessmentId: 'asm-int-1' });
    expect(t.assessment.status).toBe('IN_PROGRESS');
    expect(t.turns).toHaveLength(1);

    for (let round = 1; round <= INTERVIEW_TURNS; round++) {
      t.turns.push({
        id: `cand-${round}`,
        assessmentId: 'asm-int-1',
        turnNo: t.turns.length + 1,
        speaker: 'CANDIDATE',
        text: `Resposta do candidato na rodada ${round}`,
        rubricScores: null,
      });
      t.assessment.status = 'AWAITING_AI';
      await t.advance({ assessmentId: 'asm-int-1' });
    }

    expect(t.assessment.status).toBe('COMPLETED');
    expect(t.assessment.score).toBe(28);
    expect(t.turns).toHaveLength(INTERVIEW_TURNS * 2);
  });

  it('reexecução após a 5ª resposta já avaliada usa assessment.aiModel ou ai.model (sem gravar literal mock em live)', async () => {
    const rubric = { mastery: 4, codeConsistency: 4, depth: 4 };
    const seedFiveScoredTurns = (turns: TurnRow[]) => {
      for (let round = 1; round <= INTERVIEW_TURNS; round++) {
        turns.push(
          {
            id: `ai-${round}`,
            assessmentId: 'asm-int-1',
            turnNo: round * 2 - 1,
            speaker: 'AI',
            text: `Pergunta ${round}`,
            rubricScores: null,
          },
          {
            id: `cand-${round}`,
            assessmentId: 'asm-int-1',
            turnNo: round * 2,
            speaker: 'CANDIDATE',
            text: `Resposta ${round}`,
            rubricScores: rubric,
          },
        );
      }
    };

    // Caso 1: reexecução em modo live sem assessment.aiModel gravado → usa ai.model
    const tLive = setup({ aiMode: 'live', aiModel: 'gemini-flash-latest' });
    seedFiveScoredTurns(tLive.turns);
    await tLive.advance({ assessmentId: 'asm-int-1' });
    expect(tLive.assessment.status).toBe('COMPLETED');
    expect(tLive.assessment.aiModel).toBe('gemini-flash-latest');
    expect(tLive.runSpy).not.toHaveBeenCalled();

    // Caso 2: reexecução quando assessment.aiModel já está preenchido → preserva assessment.aiModel
    const tExisting = setup({
      aiMode: 'live',
      aiModel: 'gemini-flash-latest',
      initialAiModel: 'gemini-pro-latest',
    });
    seedFiveScoredTurns(tExisting.turns);
    await tExisting.advance({ assessmentId: 'asm-int-1' });
    expect(tExisting.assessment.status).toBe('COMPLETED');
    expect(tExisting.assessment.aiModel).toBe('gemini-pro-latest');
    expect(tExisting.runSpy).not.toHaveBeenCalled();
  });
});
