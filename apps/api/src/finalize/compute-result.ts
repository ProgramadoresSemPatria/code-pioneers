import type { Prisma } from '@prisma/client';
import { computeFinalScore, computeTrackingScore, type ScoreBreakdown } from '@cp/shared/score';
import { ACTIVE_LESSON_IN_MODULE, ACTIVE_MODULE } from '../common/active-content';
import { AppError } from '../common/errors';

const REQUIRED_ASSESSMENTS = ['EXAM', 'PRACTICAL', 'INTERVIEW'] as const;

/** Campos que `computeResult` lê da matrícula. Compartilhado pelo finalize e pela leitura do resultado. */
export const RESULT_SELECT = {
  id: true,
  status: true,
  trail: {
    select: {
      slug: true,
      name: true,
      modules: {
        where: ACTIVE_MODULE,
        select: { lessons: { where: ACTIVE_LESSON_IN_MODULE, select: { id: true } } },
      },
    },
  },
  assessments: { select: { type: true, status: true, score: true } },
  lessonProgress: { select: { lessonId: true, completedAt: true } },
  comprehensionChecks: {
    where: { status: 'DONE' },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { lessonId: true, aiLevel: true },
  },
} satisfies Prisma.EnrollmentSelect;

export type ResultEnrollment = Prisma.EnrollmentGetPayload<{ select: typeof RESULT_SELECT }>;

export type ComputedResult = ReturnType<typeof computeFinalScore> & { breakdown: ScoreBreakdown };

/**
 * Recalcula a nota a partir do que está no banco (a nota final não é gravada). Leitura pura:
 * sem escrita, sem mudança de status. Lança `ASSESSMENTS_PENDING` se faltar avaliação concluída.
 *
 * ADR 0013: dado corrompido fora da faixa faz `computeTrackingScore`/`computeFinalScore` lançar
 * `RangeError` (500 genérico); nunca vira nota inválida.
 */
export function computeResult(enrollment: ResultEnrollment): ComputedResult {
  const byType = new Map(enrollment.assessments.map((a) => [a.type, a]));
  for (const type of REQUIRED_ASSESSMENTS) {
    const assessment = byType.get(type);
    if (!assessment || assessment.status !== 'COMPLETED' || assessment.score === null) {
      throw new AppError(
        409,
        'ASSESSMENTS_PENDING',
        'Todas as avaliações precisam estar concluídas antes de finalizar.',
      );
    }
  }

  const exam = byType.get('EXAM')!.score!;
  const practical = byType.get('PRACTICAL')!.score!;
  const interview = byType.get('INTERVIEW')!.score!;

  const lessonIds = enrollment.trail.modules.flatMap((m) => m.lessons.map((l) => l.id));
  const completedAt = new Map(enrollment.lessonProgress.map((p) => [p.lessonId, p.completedAt]));
  const latestDone = new Map<string, number | null>();
  for (const check of enrollment.comprehensionChecks) {
    if (!latestDone.has(check.lessonId)) {
      latestDone.set(check.lessonId, check.aiLevel);
    }
  }

  let completedLessons = 0;
  const aiLevels: number[] = [];
  for (const lessonId of lessonIds) {
    if (completedAt.get(lessonId) != null && latestDone.has(lessonId)) {
      completedLessons += 1;
    }
    const level = latestDone.get(lessonId);
    if (typeof level === 'number') {
      aiLevels.push(level);
    }
  }

  const avgAiLevel =
    aiLevels.length > 0 ? aiLevels.reduce((sum, n) => sum + n, 0) / aiLevels.length : 0;

  const tracking = computeTrackingScore({
    completedLessons,
    totalLessons: lessonIds.length,
    avgAiLevel,
  });
  const breakdown = { exam, practical, interview, tracking };
  return { breakdown, ...computeFinalScore(breakdown) };
}
