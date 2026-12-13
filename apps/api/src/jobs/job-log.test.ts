import { EventEmitter } from 'node:events';
import type { Queue, Worker } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';
import { enqueuePing, logJobEvents } from './queues';

function fakeWorker(): Worker & EventEmitter {
  return new EventEmitter() as unknown as Worker & EventEmitter;
}

describe('logJobEvents', () => {
  it('registra o nome e o retorno do job concluído (pong)', () => {
    const worker = fakeWorker();
    const logger = { log: vi.fn(), error: vi.fn() };
    logJobEvents(worker, logger);

    worker.emit('completed', { id: '7', name: 'system.ping' }, 'pong');

    expect(logger.log).toHaveBeenCalledWith('job system.ping #7 concluído: pong');
  });

  it('registra as contagens da faxina periódica (e mais nada)', () => {
    const worker = fakeWorker();
    const logger = { log: vi.fn(), error: vi.fn() };
    logJobEvents(worker, logger);
    worker.emit('completed', { id: '9', name: 'system.housekeeping' }, { expiredChecks: 1, loginThrottles: 2, practicalAttempts: 0 });
    expect(logger.log).toHaveBeenCalledWith(
      'job system.housekeeping #9 concluído: {"expiredChecks":1,"loginThrottles":2,"practicalAttempts":0}',
    );
  });

  it('registra a falha só com a mensagem, sem os dados do job', () => {
    const worker = fakeWorker();
    const logger = { log: vi.fn(), error: vi.fn() };
    logJobEvents(worker, logger);

    worker.emit('failed', { id: '8', name: 'x', data: { segredo: 's' } }, new Error('boom'));

    expect(logger.error).toHaveBeenCalledWith('job x #8 falhou: Error: boom');
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('segredo');
  });

  it('corta mensagens de erro longas (podem citar conteúdo do aluno)', () => {
    const worker = fakeWorker();
    const logger = { log: vi.fn(), error: vi.fn() };
    logJobEvents(worker, logger);

    worker.emit('failed', { id: '10', name: 'ai.review' }, new Error('x'.repeat(500)));

    const line = String(logger.error.mock.calls[0]?.[0]);
    expect(line.length).toBeLessThan(260);
    expect(line).toContain('…');
  });

  it('só registra o retorno de jobs do sistema (o retorno de outros jobs pode ter dado do aluno)', () => {
    const worker = fakeWorker();
    const logger = { log: vi.fn(), error: vi.fn() };
    logJobEvents(worker, logger);

    worker.emit('completed', { id: '9', name: 'ai.review' }, { nota: 10 });

    expect(logger.log).toHaveBeenCalledWith('job ai.review #9 concluído');
  });
});

describe('enqueuePing', () => {
  it('enfileira system.ping e devolve o id do job', async () => {
    const add = vi.fn().mockResolvedValue({ id: '42' });
    const id = await enqueuePing({ add } as unknown as Queue);
    expect(add).toHaveBeenCalledWith(
      'system.ping',
      {},
      expect.objectContaining({ removeOnComplete: true }),
    );
    expect(id).toBe('42');
  });
});
