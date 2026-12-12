import { Queue, Worker } from 'bullmq';

export const SYSTEM_QUEUE = 'system';

export interface QueueOpts {
  /** Prefixo das chaves no Redis (BullMQ usa "bull" por padrão). Os testes usam um prefixo próprio. */
  prefix?: string;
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

export function createSystemWorker(opts: QueueOpts = {}): Worker {
  return new Worker(
    SYSTEM_QUEUE,
    (job) => {
      if (job.name === 'system.ping') return Promise.resolve('pong');
      return Promise.reject(new Error(`job desconhecido: ${job.name}`));
    },
    { connection: redisConnection(), prefix: opts.prefix },
  );
}

export interface JobLogger {
  log(message: string): void;
  error(message: string): void;
}

/** Jobs cujo retorno pode ir para o log (não carregam dado de aluno). */
const LOGGABLE_RESULT = new Set(['system.ping']);

/**
 * Registra a conclusão e a falha dos jobs. Nunca registra `job.data`; o retorno só
 * aparece para jobs do sistema (ex.: `pong`, usado para conferir o deploy).
 */
export function logJobEvents(worker: Worker, logger: JobLogger): void {
  worker.on('completed', (job, result: unknown) => {
    const suffix = LOGGABLE_RESULT.has(job.name) ? `: ${String(result)}` : '';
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
