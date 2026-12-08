import { Queue, QueueEvents, Worker } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  SYSTEM_QUEUE,
  createSystemQueue,
  createSystemWorker,
  parseRedisUrl,
  redisConnection,
} from './queues';

const PREFIX = 'cp-test';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

describe('fila system', () => {
  let systemQueue: Queue;
  let worker: Worker;
  let events: QueueEvents;

  beforeAll(async () => {
    const { host } = parseRedisUrl(process.env.REDIS_URL ?? 'redis://localhost:6379');
    if (!LOCAL_HOSTS.includes(host)) {
      throw new Error('queues.test recusa rodar contra um Redis não local');
    }
    systemQueue = createSystemQueue({ prefix: PREFIX });
    worker = createSystemWorker({ prefix: PREFIX });
    events = new QueueEvents(SYSTEM_QUEUE, { connection: redisConnection(), prefix: PREFIX });
    await events.waitUntilReady();
    await worker.waitUntilReady();
  });

  afterAll(async () => {
    await systemQueue?.obliterate({ force: true });
    await worker?.close();
    await events?.close();
    await systemQueue?.close();
  });

  it('system.ping devolve pong', async () => {
    const job = await systemQueue.add('system.ping', {});
    expect(await job.waitUntilFinished(events, 5000)).toBe('pong');
  });
});
