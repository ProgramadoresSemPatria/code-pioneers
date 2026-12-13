import { Inject, Injectable } from '@nestjs/common';
import { resultViewSchema, type ResultView } from '@cp/shared/dto/result';
import { scoreBreakdownSchema, type Stage } from '@cp/shared/score';
import { AppError } from '../common/errors';
import { ACTIVE_STATUSES } from '../enrollments/module-states';
import { PrismaClient } from '../prisma/prisma';
import { computeResult, RESULT_SELECT } from './compute-result';

const noResult = (): AppError =>
  new AppError(404, 'NO_RESULT', 'Você ainda não tem um resultado de certificação.');

/**
 * Leitura do resultado (ADR 0025). Sem efeito colateral: não muda status, não cria liberação.
 * A nota é recalculada por `computeResult`, a mesma função do finalize.
 */
@Injectable()
export class ResultService {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async getMyResult(userId: string): Promise<ResultView> {
    const id = await this.pickEnrollmentId(userId);
    const enrollment = await this.prisma.enrollment.findFirstOrThrow({
      where: { id, userId },
      select: {
        ...RESULT_SELECT,
        certificate: {
          select: {
            publicCode: true,
            status: true,
            finalScore: true,
            level: true,
            scoreBreakdown: true,
          },
        },
      },
    });

    const cert = enrollment.certificate;
    // Com certificado emitido (válido ou revogado), vale o que foi assinado: nota, nível e
    // breakdown gravados, não o recálculo (ADR 0025).
    const signed =
      enrollment.status === 'CERTIFIED' && cert
        ? {
            total: cert.finalScore,
            level: cert.level === 'DISTINCTION' ? ('distinction' as const) : ('approved' as const),
            breakdown: scoreBreakdownSchema.parse(cert.scoreBreakdown),
            failedStages: [] as Stage[],
          }
        : null;
    const { breakdown, total, level, failedStages } = signed ?? computeResult(enrollment);
    const passed = enrollment.status !== 'FAILED';

    return resultViewSchema.parse({
      enrollmentId: enrollment.id,
      status: enrollment.status,
      trail: { slug: enrollment.trail.slug, name: enrollment.trail.name },
      result: passed ? 'passed' : 'failed',
      total,
      level: passed ? (level ?? 'approved') : null,
      breakdown,
      failedStages,
      certificate: cert ? { code: cert.publicCode, status: cert.status } : null,
    });
  }

  /** Ativa finalizada → ela; ativa em andamento → nada; sem ativa → a reprovação mais recente. */
  private async pickEnrollmentId(userId: string): Promise<string> {
    const active = await this.prisma.enrollment.findFirst({
      where: { userId, status: { in: [...ACTIVE_STATUSES] } },
      select: { id: true, status: true },
    });
    if (active) {
      if (active.status === 'APPROVED' || active.status === 'CERTIFIED') return active.id;
      throw noResult();
    }
    const failed = await this.prisma.enrollment.findFirst({
      where: { userId, status: 'FAILED' },
      orderBy: [
        { finishedAt: { sort: 'desc', nulls: 'last' } },
        { startedAt: 'desc' },
        { id: 'desc' },
      ],
      select: { id: true },
    });
    if (!failed) throw noResult();
    return failed.id;
  }
}
