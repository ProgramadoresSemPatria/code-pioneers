import { Queue } from 'bullmq';
import { afterEach, describe, expect, it } from 'vitest';
import { SYSTEM_QUEUE, enqueuePing } from './queues';

// Redis que nunca responde: porta 1 no loopback recusa a conexão e o ioredis
// tenta de novo para sempre (maxRetriesPerRequest: null). Não precisa de Redis rodando.
function unreachableQueue(): Queue {
  return new Queue(SYSTEM_QUEUE, {
    connection: { host: '127.0.0.1', port: 1, maxRetriesPerRequest: null },
    prefix: 'cp-test-timeout',
  });
}

describe('enqueuePing com Redis inacessível', () => {
  let queue: Queue | undefined;

  afterEach(() => {
    // Com o Redis fora do ar, close()/disconnect() também esperam para sempre: não aguarda.
    void queue?.disconnect().catch(() => undefined);
    queue = undefined;
  });

  it('falha dentro do prazo em vez de esperar para sempre', async () => {
    queue = unreachableQueue();
    queue.on('error', () => undefined); // o ioredis reclama da conexão recusada a cada tentativa
    const started = Date.now();
    await expect(enqueuePing(queue, { timeoutMs: 200 })).rejects.toThrow(
      'Redis não respondeu em 200ms',
    );
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
