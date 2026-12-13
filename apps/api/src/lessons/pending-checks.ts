import { assertTransition } from '@cp/shared/transitions';
import type { PrismaClient } from '../prisma/prisma';

/** Tempo em que um check PENDING ainda bloqueia um novo envio da mesma aula (depois, o worker é dado como morto). */
export const PENDING_CHECK_WINDOW_MS = 10 * 60_000;

type CheckDb = { comprehensionCheck: Pick<PrismaClient['comprehensionCheck'], 'updateMany'> };

/**
 * Faxina de PENDING abandonado (worker morto): vira FAILED_AI, sem nota. Única implementação: usada pelo envio da
 * explicação (com escopo matrícula+aula) e pelo job periódico (sem escopo). Condicional ao status: não sobrescreve
 * uma conclusão concorrente. Devolve quantos registros mudaram.
 */
export async function expireStalePendingChecks(
  db: CheckDb,
  opts: { enrollmentId?: string; lessonId?: string; now?: Date } = {},
): Promise<number> {
  assertTransition('check', 'PENDING', 'FAILED_AI');
  const now = opts.now ?? new Date();
  const { count } = await db.comprehensionCheck.updateMany({
    where: {
      ...(opts.enrollmentId ? { enrollmentId: opts.enrollmentId } : {}),
      ...(opts.lessonId ? { lessonId: opts.lessonId } : {}),
      status: 'PENDING',
      createdAt: { lte: new Date(now.getTime() - PENDING_CHECK_WINDOW_MS) },
    },
    data: { status: 'FAILED_AI' },
  });
  return count;
}
