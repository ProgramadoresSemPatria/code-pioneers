import { Inject, Injectable } from '@nestjs/common';
import { finalizeResultSchema, type FinalizeResult } from '@cp/shared/dto/result';
import { computeFinalScore, computeTrackingScore } from '@cp/shared/score';
import { assertTransition, InvalidTransitionError } from '@cp/shared/transitions';
import { createRelease, type ReleaseView } from '../certificates/release.service';
import { AppError } from '../common/errors';
import { PrismaClient } from '../prisma/prisma';

const REQUIRED_ASSESSMENTS = ['EXAM', 'PRACTICAL', 'INTERVIEW'] as const;
const FINALIZED_STATUSES = new Set(['APPROVED', 'CERTIFIED', 'FAILED']);

@Injectable()
export class FinalizeService {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async finalize(userId: string, enrollmentId: string, shareEvidence: boolean): Promise<FinalizeResult> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { id: enrollmentId, userId },
      select: {
        id: true,
        status: true,
        trail: {
          select: {
            modules: {
              select: {
                lessons: { select: { id: true } },
              },
            },
          },
        },
        assessments: {
          select: { type: true, status: true, score: true },
        },
        lessonProgress: {
          select: { lessonId: true, completedAt: true },
        },
        comprehensionChecks: {
          where: { status: 'DONE' },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { lessonId: true, aiLevel: true },
        },
      },
    });

    if (!enrollment) {
      throw new AppError(404, 'NOT_FOUND', 'Matrícula não encontrada.');
    }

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
    const finalScore = computeFinalScore(breakdown);
    const passed = finalScore.level !== null;
    const nextStatus = passed ? 'APPROVED' : 'FAILED';
    const baseResult = {
      result: passed ? ('passed' as const) : ('failed' as const),
      total: finalScore.total,
      level: finalScore.level,
      breakdown,
      failedStages: finalScore.failedStages,
    };

    // Idempotência: se já foi finalizada antes, devolve o resultado recalculado sem gerar nem expor nova liberação.
    if (FINALIZED_STATUSES.has(enrollment.status)) {
      return finalizeResultSchema.parse(baseResult);
    }

    let release: ReleaseView | undefined;
    try {
      release = await this.prisma.$transaction(async (tx) => {
        assertTransition('enrollment', enrollment.status, nextStatus);
        const updated = await tx.enrollment.updateMany({
          where: { id: enrollment.id, status: 'ASSESSING' },
          data: {
            status: nextStatus,
            shareEvidence,
            finishedAt: new Date(),
          },
        });
        if (updated.count === 0) {
          const current = await tx.enrollment.findUnique({
            where: { id: enrollment.id },
            select: { status: true },
          });
          if (current && FINALIZED_STATUSES.has(current.status)) {
            return undefined;
          }
          throw new AppError(
            409,
            'INVALID_TRANSITION',
            'Matrícula não pode ser finalizada no estado atual.',
          );
        }
        return passed ? await createRelease(tx, enrollment.id) : undefined;
      });
    } catch (err) {
      if (err instanceof InvalidTransitionError) {
        throw new AppError(409, 'INVALID_TRANSITION', err.message);
      }
      throw err;
    }

    return finalizeResultSchema.parse(release ? { ...baseResult, release } : baseResult);
  }
}
