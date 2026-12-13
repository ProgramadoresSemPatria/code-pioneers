import { expireOrphanedPendingChecks } from '../lessons/pending-checks';
import type { Queue } from 'bullmq';
import type { PrismaClient } from '../prisma/prisma';

/** Nome do job periódico na fila `system` e id do seu scheduler (um só, mesmo com várias réplicas). */
export const HOUSEKEEPING_JOB = 'system.housekeeping';
export const HOUSEKEEPING_EVERY_MS = 5 * 60_000;
/** Linha de LoginThrottle sem atraso vigente e sem atividade há mais que isso é apagada. */
export const LOGIN_THROTTLE_RETENTION_MS = 24 * 3_600_000;
/** O teto diário só olha as últimas 24 h; a folga evita apagar o que ainda conta. */
export const PRACTICAL_ATTEMPT_RETENTION_MS = 48 * 3_600_000;

type HousekeepingDb = {
  comprehensionCheck: Pick<PrismaClient['comprehensionCheck'], 'updateMany' | 'findMany'>;
  loginThrottle: Pick<PrismaClient['loginThrottle'], 'deleteMany'>;
  practicalAttempt: Pick<PrismaClient['practicalAttempt'], 'deleteMany'>;
};

export type HousekeepingResult = {
  expiredChecks: number;
  loginThrottles: number;
  practicalAttempts: number;
};

/** Faxina idempotente (cada passo é um UPDATE/DELETE condicional): duas execuções simultâneas não se atrapalham. */
export async function runHousekeeping(
  db: HousekeepingDb,
  aiQueue: Pick<Queue, 'getJob'>,
  now: Date = new Date(),
): Promise<HousekeepingResult> {
  const expiredChecks = await expireOrphanedPendingChecks(db, aiQueue, { now });
  const throttles = await db.loginThrottle.deleteMany({
    where: {
      OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
      updatedAt: { lt: new Date(now.getTime() - LOGIN_THROTTLE_RETENTION_MS) },
    },
  });
  const attempts = await db.practicalAttempt.deleteMany({
    where: { createdAt: { lt: new Date(now.getTime() - PRACTICAL_ATTEMPT_RETENTION_MS) } },
  });
  return { expiredChecks, loginThrottles: throttles.count, practicalAttempts: attempts.count };
}
