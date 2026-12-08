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
