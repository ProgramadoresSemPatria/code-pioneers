import { Logger } from '@nestjs/common';
import { JOB_OPTS, QUEUE, type JobMap, type JobName } from '@cp/shared/queues';
import {
  assertTransition,
  type AssessmentStatus,
  type CheckStatus,
} from '@cp/shared/transitions';
import { Queue, UnrecoverableError, Worker, type Job, type JobsOptions } from 'bullmq';
import { AiConfigError, AiRefusalError } from './ai/ai.service';
import { HOUSEKEEPING_EVERY_MS, HOUSEKEEPING_JOB } from './housekeeping';
import { processors as defaultProcessors, type Processors } from './processors';

export const SYSTEM_QUEUE = 'system';

export interface QueueOpts {
  /** Prefixo das chaves no Redis (BullMQ usa "bull" por padrão). Os testes usam um prefixo próprio. */
  prefix?: string;
}

export interface AiQueueOpts extends QueueOpts {
  queueName?: string;
  defaultJobOptions?: JobsOptions;
}

export type FinalFailureInfo = {
  [K in JobName]: {
    name: K;
    data: JobMap[K];
    attemptsMade: number;
    error: Error;
  };
}[JobName];

export type OnFinalFailure = (info: FinalFailureInfo) => Promise<void> | void;

export interface AiWorkerLogger {
  error(message: string): void;
}

export interface AiWorkerOpts extends QueueOpts {
  queueName?: string;
  processors?: Processors;
  onFinalFailure?: OnFinalFailure;
  logger?: AiWorkerLogger;
}

export interface FailedAiStore {
  getCheckStatus(checkId: string): Promise<CheckStatus | null>;
  /** Grava `status` só se o registro ainda estiver em `expected` (evita sobrescrever uma conclusão concorrente). */
  setCheckStatus(checkId: string, status: CheckStatus, expected: CheckStatus): Promise<void>;
  getAssessmentStatus(assessmentId: string): Promise<AssessmentStatus | null>;
  setAssessmentStatus(
    assessmentId: string,
    status: AssessmentStatus,
    expected: AssessmentStatus,
  ): Promise<void>;
}

export interface RedisConnection {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db?: number;
  tls?: Record<string, never>;
  maxRetriesPerRequest: null;
}

/** Converte REDIS_URL em opções do ioredis. Nunca inclui a URL (pode ter senha) nas mensagens de erro. */
export function parseRedisUrl(raw: string): RedisConnection {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('REDIS_URL inválida (valor omitido)');
  }
  if (url.protocol !== 'redis:' && url.protocol !== 'rediss:') {
    throw new Error('REDIS_URL inválida (valor omitido)');
  }
  const db = url.pathname.length > 1 ? Number(url.pathname.slice(1)) : undefined;
  if (db !== undefined && !Number.isInteger(db)) {
    throw new Error('REDIS_URL inválida (valor omitido)');
  }
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db,
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    // exigido pelo BullMQ nos workers
    maxRetriesPerRequest: null,
  };
}

export function redisConnection(): RedisConnection {
  return parseRedisUrl(process.env.REDIS_URL ?? 'redis://localhost:6379');
}

export function createSystemQueue(opts: QueueOpts = {}): Queue {
  return new Queue(SYSTEM_QUEUE, { connection: redisConnection(), prefix: opts.prefix });
}

export interface SystemWorkerOpts extends QueueOpts {
  /** Faxina periódica (`system.housekeeping`); sem ela o job é rejeitado. Devolve só contagens. */
  housekeeping?: () => Promise<Record<string, number>>;
}

export function createSystemWorker(opts: SystemWorkerOpts = {}): Worker {
  return new Worker(
    SYSTEM_QUEUE,
    (job) => {
      if (job.name === 'system.ping') return Promise.resolve('pong');
      if (job.name === HOUSEKEEPING_JOB && opts.housekeeping) return opts.housekeeping();
      return Promise.reject(new Error(`job desconhecido: ${job.name}`));
    },
    { connection: redisConnection(), prefix: opts.prefix },
  );
}

function defaultAiJobOpts(): JobsOptions {
  return {
    attempts: JOB_OPTS.attempts,
    backoff: { ...JOB_OPTS.backoff },
    removeOnComplete: JOB_OPTS.removeOnComplete,
    removeOnFail: { ...JOB_OPTS.removeOnFail },
  };
}

export function createAiQueue(opts: AiQueueOpts = {}): Queue {
  return new Queue(opts.queueName ?? QUEUE.ai, {
    connection: redisConnection(),
    prefix: opts.prefix,
    defaultJobOptions: opts.defaultJobOptions ?? defaultAiJobOpts(),
  });
}

/** Prazo para o Redis aceitar o job: com `maxRetriesPerRequest: null` o ioredis esperaria para sempre. */
export const ENQUEUE_TIMEOUT_MS = 5_000;

export async function enqueueAiJob<K extends JobName>(
  queue: Queue,
  name: K,
  data: JobMap[K],
  opts?: JobsOptions,
  { timeoutMs = ENQUEUE_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<Job<JobMap[K]>> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Redis não respondeu em ${timeoutMs}ms`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      queue.add(name, data, { ...defaultAiJobOpts(), ...opts }) as Promise<Job<JobMap[K]>>,
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Falha definitiva: esgotou as tentativas ou o erro é `UnrecoverableError` (o BullMQ encerra o job
 * antes de `attemptsMade >= attempts`; sem isso o registro ficaria preso em PENDING).
 */
export function isFinalFailure(
  job: Pick<Job, 'attemptsMade' | 'opts'> | undefined,
  err?: Error,
): boolean {
  if (!job) return false;
  if (err instanceof UnrecoverableError) return true;
  const maxAttempts = job.opts.attempts ?? 1;
  return job.attemptsMade >= maxAttempts;
}

/**
 * Marca o registro correspondente como `FAILED_AI` após todas as tentativas falharem,
 * sempre validando a transição de estado via `assertTransition` (ADR 0004).
 */
export async function markFailedAi(store: FailedAiStore, info: FinalFailureInfo): Promise<void> {
  if (info.name === 'comprehension.evaluate') {
    const current = await store.getCheckStatus(info.data.checkId);
    if (!current || current === 'FAILED_AI') return;
    assertTransition('check', current, 'FAILED_AI');
    await store.setCheckStatus(info.data.checkId, 'FAILED_AI', current);
    return;
  }

  const current = await store.getAssessmentStatus(info.data.assessmentId);
  if (!current || current === 'FAILED_AI') return;
  assertTransition('assessment', current, 'FAILED_AI');
  await store.setAssessmentStatus(info.data.assessmentId, 'FAILED_AI', current);
}

function isJobName(name: string): name is JobName {
  return (
    name === 'comprehension.evaluate' ||
    name === 'practical.review' ||
    name === 'interview.advance'
  );
}

function extractRecordId(job: Pick<Job, 'id' | 'name' | 'data'>): string {
  const data = job.data as { checkId?: unknown; assessmentId?: unknown } | null | undefined;
  if (job.name === 'comprehension.evaluate' && typeof data?.checkId === 'string') {
    return data.checkId;
  }
  if (typeof data?.assessmentId === 'string') {
    return data.assessmentId;
  }
  return job.id ?? 'desconhecido';
}

/**
 * Agenda a faxina a cada 5 min. `upsertJobScheduler` é idempotente por id: todas as réplicas do processo jobs
 * podem chamá-la no boot e continua existindo um único agendamento (e um único job por tick).
 */
export async function scheduleHousekeeping(
  queue: Queue,
  everyMs: number = HOUSEKEEPING_EVERY_MS,
): Promise<void> {
  await queue.upsertJobScheduler(
    HOUSEKEEPING_JOB,
    { every: everyMs },
    { name: HOUSEKEEPING_JOB, opts: { removeOnComplete: 10, removeOnFail: 50 } },
  );
}

export function createAiWorker(opts: AiWorkerOpts = {}): Worker {
  const handlers = opts.processors ?? defaultProcessors;
  const logger: AiWorkerLogger = opts.logger ?? new Logger('ai-worker');
  const worker = new Worker(
    opts.queueName ?? QUEUE.ai,
    async (job) => {
      if (!isJobName(job.name)) {
        throw new Error(`job desconhecido na fila ai: ${job.name}`);
      }
      const handler = handlers[job.name] as (data: unknown) => Promise<void>;
      try {
        await handler(job.data);
      } catch (err) {
        // Erro de configuração ou recusa da IA: repetir não adianta (e custa de novo), o BullMQ desiste na hora.
        if (err instanceof AiConfigError || err instanceof AiRefusalError) throw new UnrecoverableError(err.message);
        throw err;
      }
    },
    { connection: redisConnection(), prefix: opts.prefix },
  );

  if (opts.onFinalFailure) {
    const onFinalFailure = opts.onFinalFailure;
    worker.on('failed', (job, err) => {
      if (!job || !isFinalFailure(job, err) || !isJobName(job.name)) return;
      const info = {
        name: job.name,
        data: job.data as JobMap[typeof job.name],
        attemptsMade: job.attemptsMade,
        error: err,
      } as FinalFailureInfo;
      void Promise.resolve(onFinalFailure(info)).catch((handlerErr: unknown) => {
        const message = handlerErr instanceof Error ? handlerErr.message : String(handlerErr);
        const recordId = extractRecordId(job);
        logger.error(`falha em onFinalFailure (${job.name}, id=${recordId}): ${message}`);
      });
    });
  }

  return worker;
}

export interface JobLogger {
  log(message: string): void;
  error(message: string): void;
}

/** Jobs cujo retorno pode ir para o log (não carregam dado de aluno). */
const LOGGABLE_RESULT = new Set(['system.ping', HOUSEKEEPING_JOB]);

/**
 * Registra a conclusão e a falha dos jobs. Nunca registra `job.data`; o retorno só
 * aparece para jobs do sistema (ex.: `pong`, usado para conferir o deploy).
 */
export function logJobEvents(worker: Worker, logger: JobLogger): void {
  worker.on('completed', (job, result: unknown) => {
    const suffix = LOGGABLE_RESULT.has(job.name)
      ? `: ${typeof result === 'string' ? result : JSON.stringify(result)}`
      : '';
    logger.log(`job ${job.name} #${job.id} concluído${suffix}`);
  });
  worker.on('failed', (job, err) => {
    logger.error(`job ${job?.name ?? '?'} #${job?.id ?? '?'} falhou: ${shortError(err)}`);
  });
}

/** Erro de job pode citar a submissão ou a resposta da IA: só o nome e o começo da mensagem. */
function shortError(err: Error): string {
  const max = 200;
  const msg = err.message.length > max ? `${err.message.slice(0, max)}…` : err.message;
  return `${err.name}: ${msg}`;
}

export const PING_TIMEOUT_MS = 10_000;

/**
 * Enfileira um `system.ping`; o worker responde `pong` no log. Devolve o id do job.
 * Com `maxRetriesPerRequest: null`, o ioredis espera o Redis para sempre: por isso o prazo.
 */
export async function enqueuePing(
  queue: Queue,
  { timeoutMs = PING_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<string | undefined> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Redis não respondeu em ${timeoutMs}ms`));
    }, timeoutMs);
  });
  try {
    const job = await Promise.race([
      queue.add('system.ping', {}, { removeOnComplete: true, removeOnFail: 100 }),
      timeout,
    ]);
    return job.id;
  } finally {
    clearTimeout(timer);
  }
}
