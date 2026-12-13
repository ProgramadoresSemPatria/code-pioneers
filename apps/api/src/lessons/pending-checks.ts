import { assertTransition } from '@cp/shared/transitions';
import type { PrismaClient } from '../prisma/prisma';

/** Tempo em que um check PENDING ainda bloqueia um novo envio da mesma aula (depois, o worker é dado como morto). */
export const PENDING_CHECK_WINDOW_MS = 10 * 60_000;

/**
 * Teto absoluto: PENDING com mais de 2 h expira mesmo com o job ainda aparecendo na fila. O worker tenta 3 vezes
 * com backoff exponencial (segundos a poucos minutos) e a chamada da IA tem prazo; 2 h cobre com folga uma fila
 * muito acumulada e ainda assim destrava o aluno se o job ficar órfão/preso (ex.: worker morto em `active`).
 */
export const PENDING_CHECK_HARD_CAP_MS = 2 * 3_600_000;
/** Máximo de candidatos olhados por execução da faxina global (cada um custa uma ida ao Redis). */
export const PENDING_CHECK_SWEEP_LIMIT = 500;

/** Id determinístico do job de avaliação: permite à faxina consultar a fila. (BullMQ não aceita `:` no id.) */
export const comprehensionJobId = (checkId: string): string => `comprehension-${checkId}`;

/** Estados em que o job ainda vai ser (ou está sendo) processado. */
const LIVE_JOB_STATES = new Set(['waiting', 'active', 'delayed', 'prioritized', 'waiting-children']);

type CheckDb = { comprehensionCheck: Pick<PrismaClient['comprehensionCheck'], 'updateMany'> };
type SweepDb = { comprehensionCheck: Pick<PrismaClient['comprehensionCheck'], 'updateMany' | 'findMany'> };
type JobLookup = { getJob(id: string): Promise<{ getState(): Promise<string> } | undefined> };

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

/**
 * Faxina GLOBAL: expira PENDING com mais de 10 min só se o job dele não existir mais na fila ou estiver em estado
 * final (failed/completed/unknown). Job `waiting`/`active`/`delayed` ainda vai ser avaliado, então fica (senão a fila
 * acumulada viraria FAILED_AI sem avaliação e o reenvio gastaria o teto diário do aluno). Exceção: mais de 2 h
 * (`PENDING_CHECK_HARD_CAP_MS`) expira sempre. Em lote, no máximo 500 candidatos (os mais antigos) por execução.
 */
export async function expireOrphanedPendingChecks(
  db: SweepDb,
  queue: JobLookup,
  opts: { now?: Date } = {},
): Promise<number> {
  assertTransition('check', 'PENDING', 'FAILED_AI');
  const now = opts.now ?? new Date();
  const candidates = await db.comprehensionCheck.findMany({
    where: { status: 'PENDING', createdAt: { lte: new Date(now.getTime() - PENDING_CHECK_WINDOW_MS) } },
    orderBy: { createdAt: 'asc' },
    take: PENDING_CHECK_SWEEP_LIMIT,
    select: { id: true, createdAt: true },
  });
  const capAt = now.getTime() - PENDING_CHECK_HARD_CAP_MS;
  const expire: string[] = [];
  for (const c of candidates) {
    if (c.createdAt.getTime() <= capAt) {
      expire.push(c.id);
      continue;
    }
    const job = await queue.getJob(comprehensionJobId(c.id));
    const state = job ? await job.getState() : 'unknown';
    if (!LIVE_JOB_STATES.has(state)) expire.push(c.id);
  }
  if (expire.length === 0) return 0;
  const { count } = await db.comprehensionCheck.updateMany({
    where: { id: { in: expire }, status: 'PENDING' },
    data: { status: 'FAILED_AI' },
  });
  return count;
}
