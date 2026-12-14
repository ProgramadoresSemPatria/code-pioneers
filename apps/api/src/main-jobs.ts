import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadDevEnv } from './common/load-dev-env';
import { GithubClient } from './assessments/github.client';
import { ContentService } from './content/content.service';
import { AiService } from './jobs/ai/ai.service';
import { createPrismaFailedAiStore } from './jobs/failed-ai-store';
import { JobsModule } from './jobs/jobs.module';
import { createProcessors } from './jobs/processors';
import { runHousekeeping } from './jobs/housekeeping';
import {
  createAiQueue,
  createAiWorker,
  createSystemQueue,
  createSystemWorker,
  logJobEvents,
  markFailedAi,
  scheduleHousekeeping,
} from './jobs/queues';
import { PrismaClient } from './prisma/prisma';

loadDevEnv();

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(JobsModule);
  app.enableShutdownHooks();
  const logger = new Logger('jobs');
  const prisma = app.get(PrismaClient);
  // Só consulta jobs (getJob) para a faxina não expirar check que ainda está na fila.
  const aiQueue = createAiQueue();
  aiQueue.on('error', (err) => logger.error(`fila ai: ${err.message}`));
  const worker = createSystemWorker({ housekeeping: () => runHousekeeping(prisma, aiQueue) });
  worker.on('error', (err) => logger.error(`worker system: ${err.message}`));
  logJobEvents(worker, logger);
  await worker.waitUntilReady();
  logger.log('worker "system" conectado ao Redis');

  const systemQueue = createSystemQueue();
  systemQueue.on('error', (err) => logger.error(`fila system: ${err.message}`));
  await scheduleHousekeeping(systemQueue);
  logger.log('faxina periódica agendada (a cada 5 min)');

  const store = createPrismaFailedAiStore(prisma);
  const aiWorker = createAiWorker({
    processors: createProcessors({
      prisma,
      ai: app.get(AiService),
      content: app.get(ContentService),
      github: new GithubClient(),
    }),
    onFinalFailure: (info) => markFailedAi(store, info),
    logger,
  });
  aiWorker.on('error', (err) => logger.error(`worker ai: ${err.message}`));
  logJobEvents(aiWorker, logger);
  await aiWorker.waitUntilReady();
  logger.log('worker "ai" conectado ao Redis');

  const shutdown = async (): Promise<void> => {
    await Promise.all([worker.close(), aiWorker.close(), systemQueue.close(), aiQueue.close()]);
    await app.close();
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown());
  process.once('SIGINT', () => void shutdown());
}

bootstrap().catch((err: unknown) => {
  // err.message de REDIS_URL inválida já vem sem a URL
  const message = err instanceof Error ? err.message : 'erro desconhecido';
  new Logger('jobs').error(`falha ao iniciar: ${message}`);
  process.exit(1);
});
