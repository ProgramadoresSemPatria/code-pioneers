import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { interviewQuestionSchema, interviewScoreSchema } from '@cp/shared/ai-schemas/interview';
import { lessonSection } from '@cp/shared/content';
import { trailSlugSchema } from '@cp/shared/public-code';
import { INTERVIEW_TURNS, type JobMap } from '@cp/shared/queues';
import { parseGithubUrl } from '@cp/shared/repo';
import { interviewTurnRubricSchema, scoreInterview, type InterviewTurnRubric } from '@cp/shared/score';
import { assertTransition } from '@cp/shared/transitions';
import type { GithubClient } from '../../assessments/github.client';
import type { ContentService } from '../../content/content.service';
import { isWritableStatus } from '../../enrollments/module-states';
import type { PrismaClient } from '../../prisma/prisma';
import { AiConfigError, type AiService } from '../ai/ai.service';
import { downloadCodeSnapshot, readCodeSnapshot } from './code-snapshot';
import { buildSubmission } from './practical-review';

export interface InterviewAdvanceDeps {
  prisma: PrismaClient;
  ai: AiService;
  content: ContentService;
  github: GithubClient;
}

const logger = new Logger('interview-advance');

const decisionPointsSchema = z.object({
  decisionPoints: z.array(z.string()).optional(),
});

function extractDecisionPoints(aiReview: unknown): string[] {
  const parsed = decisionPointsSchema.safeParse(aiReview);
  return parsed.success && parsed.data.decisionPoints ? parsed.data.decisionPoints : [];
}

function formatHistory(turns: readonly { turnNo: number; speaker: 'AI' | 'CANDIDATE'; text: string }[]): string {
  if (turns.length === 0) return '(nenhum turno anterior)';
  return turns.map((t) => `[Turno ${t.turnNo} — ${t.speaker}]: ${t.text}`).join('\n');
}

function formatDecisionPoints(points: readonly string[]): string {
  if (points.length === 0) return '(nenhum ponto de decisão listado)';
  return points.map((p, i) => `${i + 1}. ${p}`).join('\n');
}

/**
 * `interview.advance`: avança a entrevista técnica sobre o código entregue.
 * 1) Avalia a última resposta `CANDIDATE` sem `rubricScores` (e cria `IntegrityEvent` se `consistencyFlag`).
 * 2) Com `INTERVIEW_TURNS` (5) respostas avaliadas, calcula a nota (`scoreInterview`) e encerra (`COMPLETED`).
 * 3) Senão, gera a próxima pergunta (`interview-question`) com base no repositório, `decisionPoints` e histórico.
 * Idempotente em reexecuções e falhas parciais.
 */
export function createInterviewAdvance(deps: InterviewAdvanceDeps) {
  const { prisma } = deps;

  async function advance(assessmentId: string): Promise<void> {
    const a = await prisma.assessment.findUnique({
      where: { id: assessmentId },
      select: {
        id: true,
        enrollmentId: true,
        type: true,
        status: true,
        aiModel: true,
        interviewTurns: {
          orderBy: { turnNo: 'asc' },
          select: { id: true, turnNo: true, speaker: true, text: true, rubricScores: true },
        },
        enrollment: {
          select: {
            status: true,
            trail: { select: { slug: true, name: true } },
            assessments: {
              where: { type: 'PRACTICAL' },
              select: {
                practicalSubmission: {
                  select: { assessmentId: true, repoUrl: true, commitSha: true, aiReview: true, codeSnapshot: true },
                },
              },
            },
          },
        },
      },
    });

    if (!a || a.type !== 'INTERVIEW' || a.status !== 'AWAITING_AI' || !isWritableStatus(a.enrollment.status)) {
      return;
    }

    const slug = trailSlugSchema.parse(a.enrollment.trail.slug);
    const challenge = deps.content.loadChallenge(slug);
    if (!challenge.rubrica) {
      throw new AiConfigError(`trilha ${slug} sem rubrica.md`);
    }
    const interviewFocus = lessonSection(challenge.rubrica, 'Foco da entrevista') || challenge.rubrica;
    const trailName = a.enrollment.trail.name;

    const practicalSub = a.enrollment.assessments[0]?.practicalSubmission;
    const decisionPoints = extractDecisionPoints(practicalSub?.aiReview);

    // Código do prático: reaproveita o snapshot gravado (mesmo commitSha); senão baixa uma vez pelo commitSha e grava.
    // Somente leitura; o conteúdo é dado do aluno e nunca é executado nem logado.
    let cachedFilesSubmission: string | null = null;
    const loadRepoSubmission = async (): Promise<string> => {
      if (cachedFilesSubmission !== null) return cachedFilesSubmission;
      const repo = practicalSub ? parseGithubUrl(practicalSub.repoUrl) : null;
      if (!practicalSub || !repo || !practicalSub.commitSha) {
        throw new Error('entrevista sem submissão prática válida');
      }
      const sha = practicalSub.commitSha;
      let snapshot = readCodeSnapshot(practicalSub.codeSnapshot, sha);
      if (!snapshot) {
        snapshot = await downloadCodeSnapshot(deps.github, repo, sha);
        try {
          await prisma.practicalSubmission.update({
            where: { assessmentId: practicalSub.assessmentId },
            data: { codeSnapshot: snapshot },
          });
        } catch (err) {
          // Melhor esforço: sem o snapshot a próxima rodada só baixa de novo.
          logger.warn(`snapshot do prático não gravado (${a.id}): ${err instanceof Error ? err.name : 'erro'}`);
        }
      }
      cachedFilesSubmission = buildSubmission(snapshot.files);
      return cachedFilesSubmission;
    };

    const turns = [...a.interviewTurns];
    let lastModel: string | undefined;
    let lastRubricVersion: string | undefined;

    // Passo A: se o último turno for CANDIDATE sem rubricScores, avalia a resposta.
    const lastTurn = turns[turns.length - 1];
    if (lastTurn && lastTurn.speaker === 'CANDIDATE' && lastTurn.rubricScores === null) {
      const prevTurn = turns[turns.length - 2];
      const questionText = prevTurn?.speaker === 'AI' ? prevTurn.text : '(pergunta indisponível)';
      const filesBlock = await loadRepoSubmission();

      const scoreSubmission = [
        '### Pergunta feita',
        questionText,
        '',
        '### Resposta do candidato',
        lastTurn.text,
        '',
        '### Pontos de decisão do código',
        formatDecisionPoints(decisionPoints),
        '',
        '### Histórico da entrevista',
        formatHistory(turns.slice(0, -1)),
        '',
        '### Arquivos do repositório',
        filesBlock,
      ].join('\n');

      const scoreOut = await deps.ai.run(
        'interview-score',
        {
          system: { trailName, interviewFocus },
          submission: scoreSubmission,
        },
        interviewScoreSchema,
      );
      lastModel = scoreOut.model;
      lastRubricVersion = scoreOut.rubricVersion;

      await prisma.$transaction(async (tx) => {
        const { count } = await tx.interviewTurn.updateMany({
          where: { id: lastTurn.id, rubricScores: { equals: Prisma.DbNull } },
          data: { rubricScores: scoreOut.data.rubric },
        });
        if (count === 1 && scoreOut.data.consistencyFlag) {
          const existingEvents = await tx.integrityEvent.findMany({
            where: { assessmentId: a.id, type: 'inconsistency' },
            select: { payload: true },
          });
          const alreadyLogged = existingEvents.some(
            (ev) => (ev.payload as { turnNo?: unknown } | null)?.turnNo === lastTurn.turnNo,
          );
          if (!alreadyLogged) {
            await tx.integrityEvent.create({
              data: {
                enrollmentId: a.enrollmentId,
                assessmentId: a.id,
                type: 'inconsistency',
                severity: 'MED',
                payload: { turnNo: lastTurn.turnNo, note: scoreOut.data.note },
              },
            });
          }
        }
      });

      lastTurn.rubricScores = scoreOut.data.rubric;
    }

    // Passo B: se há INTERVIEW_TURNS (5) respostas avaliadas, encerra a entrevista.
    const scoredCandidateTurns = turns.filter(
      (t) => t.speaker === 'CANDIDATE' && t.rubricScores !== null,
    );
    if (scoredCandidateTurns.length >= INTERVIEW_TURNS) {
      const rubrics: InterviewTurnRubric[] = scoredCandidateTurns
        .slice(0, INTERVIEW_TURNS)
        .map((t) => interviewTurnRubricSchema.parse(t.rubricScores));
      const score = scoreInterview(rubrics, INTERVIEW_TURNS);

      assertTransition('assessment', 'AWAITING_AI', 'COMPLETED');
      await prisma.assessment.updateMany({
        where: { id: a.id, status: 'AWAITING_AI' },
        data: {
          status: 'COMPLETED',
          score,
          rubricVersion: lastRubricVersion ?? 'interview-score.v1',
          aiModel: lastModel ?? a.aiModel ?? deps.ai.model,
          finishedAt: new Date(),
        },
      });
      return;
    }

    // Passo C: ainda faltam perguntas (< INTERVIEW_TURNS).
    // Se o último turno já é AI, não gera pergunta duplicada — apenas garante IN_PROGRESS.
    if (lastTurn && lastTurn.speaker === 'AI') {
      assertTransition('assessment', 'AWAITING_AI', 'IN_PROGRESS');
      await prisma.assessment.updateMany({
        where: { id: a.id, status: 'AWAITING_AI' },
        data: { status: 'IN_PROGRESS' },
      });
      return;
    }

    const nextQuestionNumber = scoredCandidateTurns.length + 1;
    const nextTurnNo = (lastTurn?.turnNo ?? 0) + 1;
    const filesBlock = await loadRepoSubmission();

    const questionSubmission = [
      '### Pontos de decisão do código',
      formatDecisionPoints(decisionPoints),
      '',
      '### Histórico da entrevista',
      formatHistory(turns),
      '',
      '### Arquivos do repositório',
      filesBlock,
    ].join('\n');

    const questionOut = await deps.ai.run(
      'interview-question',
      {
        system: { trailName, turnNo: String(nextQuestionNumber), interviewFocus },
        submission: questionSubmission,
      },
      interviewQuestionSchema,
    );

    assertTransition('assessment', 'AWAITING_AI', 'IN_PROGRESS');
    try {
      await prisma.$transaction(async (tx) => {
        const { count } = await tx.assessment.updateMany({
          where: { id: a.id, status: 'AWAITING_AI' },
          data: { status: 'IN_PROGRESS' },
        });
        if (count === 0) return;
        await tx.interviewTurn.create({
          data: {
            assessmentId: a.id,
            turnNo: nextTurnNo,
            speaker: 'AI',
            text: questionOut.data.question,
          },
        });
      });
    } catch (err) {
      // Idempotência em P2002 de @@unique([assessmentId, turnNo]): garante IN_PROGRESS sem duplicar turno.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        await prisma.assessment.updateMany({
          where: { id: a.id, status: 'AWAITING_AI' },
          data: { status: 'IN_PROGRESS' },
        });
        return;
      }
      throw err;
    }
  }

  return async (data: JobMap['interview.advance']): Promise<void> => {
    try {
      await advance(data.assessmentId);
    } catch (err) {
      // Nunca loga código, resposta do candidato nem saída da IA.
      logger.error(
        `falha no avanço da entrevista ${data.assessmentId}: ${err instanceof Error ? err.name : 'erro'}`,
      );
      throw err;
    }
  };
}
