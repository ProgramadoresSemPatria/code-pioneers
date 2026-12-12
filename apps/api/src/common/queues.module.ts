import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import type { JobMap, JobName } from '@cp/shared/queues';
import type { Job, JobsOptions, Queue } from 'bullmq';
import { createAiQueue, enqueueAiJob } from '../jobs/queues';

export const AI_QUEUE = Symbol('AI_QUEUE');

@Injectable()
export class AiQueueService implements OnApplicationShutdown {
  constructor(@Inject(AI_QUEUE) private readonly queue: Queue) {}

  enqueue<K extends JobName>(
    name: K,
    data: JobMap[K],
    opts?: JobsOptions,
  ): Promise<Job<JobMap[K]>> {
    return enqueueAiJob(this.queue, name, data, opts);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: AI_QUEUE,
      useFactory: () => createAiQueue(),
    },
    AiQueueService,
  ],
  exports: [AI_QUEUE, AiQueueService],
})
export class QueuesModule {}
