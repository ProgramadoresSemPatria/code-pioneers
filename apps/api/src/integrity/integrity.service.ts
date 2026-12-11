import { Inject, Injectable } from '@nestjs/common';
import type { IntegrityEventsInput } from '@cp/shared/dto/integrity';
import { classifySeverity, computeIntegrityLevel, type IntegrityLevel, type Severity } from '@cp/shared/integrity';
import { AppError } from '../common/errors';
import { PrismaClient, type Prisma } from '../prisma/prisma';

// Só matrícula em andamento recebe sinais: depois disso o nível de integridade do certificado não pode mudar.
const ACTIVE: ('IN_PROGRESS' | 'ASSESSING')[] = ['IN_PROGRESS', 'ASSESSING'];

const notFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Recurso não encontrado.');

@Injectable()
export class IntegrityService {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  /** Grava o lote inteiro ou nada. A severidade é calculada aqui; o cliente nunca a define (ADR 0005). */
  async record(userId: string, events: IntegrityEventsInput['events']): Promise<number> {
    const assessmentIds = [...new Set(events.flatMap((e) => (e.assessmentId ? [e.assessmentId] : [])))];
    const assessments = assessmentIds.length
      ? await this.prisma.assessment.findMany({
          where: { id: { in: assessmentIds }, enrollment: { userId, status: { in: ACTIVE } } },
          select: { id: true, enrollmentId: true },
        })
      : [];
    const enrollmentByAssessment = new Map(assessments.map((a) => [a.id, a.enrollmentId]));
    if (enrollmentByAssessment.size !== assessmentIds.length) throw notFound();

    // Sem assessmentId, o sinal vale para a matrícula ativa (aulas, por exemplo).
    let active: string | undefined;
    const data: Prisma.IntegrityEventCreateManyInput[] = [];
    for (const e of events) {
      let enrollmentId = e.assessmentId ? enrollmentByAssessment.get(e.assessmentId) : undefined;
      if (!enrollmentId) {
        active ??= (
          await this.prisma.enrollment.findFirst({
            where: { userId, status: { in: ACTIVE } },
            select: { id: true },
          })
        )?.id;
        if (!active) throw notFound();
        enrollmentId = active;
      }
      let severity: Severity;
      try {
        severity = classifySeverity({ type: e.type, payload: e.payload });
      } catch {
        throw new AppError(422, 'UNPROCESSABLE', `Payload incompleto para o sinal ${e.type}.`);
      }
      data.push({
        enrollmentId,
        assessmentId: e.assessmentId ?? null,
        type: e.type,
        severity,
        payload: { ...e.payload, occurredAt: e.occurredAt },
      });
    }
    await this.prisma.integrityEvent.createMany({ data });
    return data.length;
  }

  /** Nível exibido no certificado (usado nas tarefas 16 e 17). Sem eventos → `high`. `db` aceita uma transação. */
  async integrityLevelFor(
    enrollmentId: string,
    db: Pick<PrismaClient, 'integrityEvent'> = this.prisma,
  ): Promise<IntegrityLevel> {
    const rows = await db.integrityEvent.findMany({ where: { enrollmentId }, select: { severity: true } });
    return computeIntegrityLevel(rows.map((r) => r.severity));
  }
}
