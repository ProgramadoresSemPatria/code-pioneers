import { Inject, Injectable } from '@nestjs/common';
import { resultViewSchema, type ResultView } from '@cp/shared/dto/result';
import { AppError } from '../common/errors';
import { ACTIVE_STATUSES } from '../enrollments/module-states';
import { PrismaClient } from '../prisma/prisma';
import { computeResult, RESULT_SELECT } from './compute-result';

const noResult = (): AppError =>
  new AppError(404, 'NO_RESULT', 'Você ainda não tem um resultado de certificação.');

/**
 * Leitura do resultado (ADR 0024). Sem efeito colateral: não muda status, não cria liberação.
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
        certificate: { select: { publicCode: true, status: true } },
      },
    });

    const { breakdown, total, level, failedStages } = computeResult(enrollment);
    const passed = enrollment.status !== 'FAILED';
    const cert = enrollment.certificate;

    return resultViewSchema.parse({
      enrollmentId: enrollment.id,
      status: enrollment.status,
      trail: { slug: enrollment.trail.slug, name: enrollment.trail.name },
      result: passed ? 'passed' : 'failed',
      total,
      level: passed ? (level ?? 'approved') : null,
      breakdown,
      failedStages,
      certificate:
        enrollment.status === 'CERTIFIED' && cert?.status === 'VALID' ? { code: cert.publicCode } : null,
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
      orderBy: [{ finishedAt: { sort: 'desc', nulls: 'last' } }, { startedAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (!failed) throw noResult();
    return failed.id;
  }
}
