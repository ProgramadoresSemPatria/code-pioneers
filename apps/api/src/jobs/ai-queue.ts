import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { JOB_OPTS, QUEUE, type JobMap, type JobName } from '@cp/shared/queues';
import { redisConnection } from './queues';

export const AI_QUEUE = Symbol('AI_QUEUE');

/** Quem enfileira trabalho de IA (ADR 0004: a API só grava o estado e enfileira). Os testes trocam por um fake. */
export interface AiJobQueue {
  add<K extends JobName>(name: K, data: JobMap[K]): Promise<void>;
}

/** Produtor BullMQ da fila `ai`. A conexão com o Redis só abre no primeiro `add`. */
@Injectable()
export class BullAiQueue implements AiJobQueue, OnModuleDestroy {
  private queue: Queue | null = null;

  async add<K extends JobName>(name: K, data: JobMap[K]): Promise<void> {
    this.queue ??= new Queue(QUEUE.ai, { connection: redisConnection() });
    await this.queue.add(name, data, { ...JOB_OPTS, backoff: { ...JOB_OPTS.backoff } });
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
  }
}
