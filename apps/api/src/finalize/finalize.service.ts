import { Inject, Injectable } from '@nestjs/common';
import { finalizeResultSchema, type FinalizeResult } from '@cp/shared/dto/result';
import { assertTransition, InvalidTransitionError } from '@cp/shared/transitions';
import { createRelease } from '../certificates/release.service';
import { AppError } from '../common/errors';
import { PrismaClient } from '../prisma/prisma';
import { computeResult, RESULT_SELECT } from './compute-result';

const FINALIZED_STATUSES = new Set(['APPROVED', 'CERTIFIED', 'FAILED']);

@Injectable()
export class FinalizeService {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async finalize(userId: string, enrollmentId: string, shareEvidence: boolean): Promise<FinalizeResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // ADR 0019: trava a linha da matrícula antes de ler o acompanhamento e as avaliações,
        // fechando a janela de corrida com `completedAt`/`DONE` tardios da P11 e serializando
        // chamadas simultâneas de finalização.
        await tx.$queryRaw`SELECT id FROM "Enrollment" WHERE id = ${enrollmentId} FOR UPDATE`;

        const enrollment = await tx.enrollment.findFirst({
          where: { id: enrollmentId, userId },
          select: RESULT_SELECT,
        });

        if (!enrollment) {
          throw new AppError(404, 'NOT_FOUND', 'Matrícula não encontrada.');
        }

        const { breakdown, ...finalScore } = computeResult(enrollment);

        // Idempotência: se a matrícula já foi finalizada, respeita o status gravado sem gerar nova
        // liberação nem sobrescrever `shareEvidence`/`finishedAt`.
        if (FINALIZED_STATUSES.has(enrollment.status)) {
          const persistedPassed = enrollment.status !== 'FAILED';
          return finalizeResultSchema.parse({
            result: persistedPassed ? 'passed' : 'failed',
            total: finalScore.total,
            level: persistedPassed ? (finalScore.level ?? 'approved') : null,
            breakdown,
            failedStages: finalScore.failedStages,
          });
        }

        const passed = finalScore.level !== null;
        const nextStatus = passed ? 'APPROVED' : 'FAILED';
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
          throw new AppError(
            409,
            'INVALID_TRANSITION',
            'Matrícula não pode ser finalizada no estado atual.',
          );
        }

        const release = passed ? await createRelease(tx, enrollment.id) : undefined;
        return finalizeResultSchema.parse({
          result: passed ? 'passed' : 'failed',
          total: finalScore.total,
          level: finalScore.level,
          breakdown,
          failedStages: finalScore.failedStages,
          ...(release ? { release } : {}),
        });
      });
    } catch (err) {
      if (err instanceof InvalidTransitionError) {
        throw new AppError(409, 'INVALID_TRANSITION', err.message);
      }
      throw err;
    }
  }
}
