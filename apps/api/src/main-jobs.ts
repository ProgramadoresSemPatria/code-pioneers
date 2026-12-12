import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadDevEnv } from './common/load-dev-env';
import { JobsModule } from './jobs/jobs.module';
import { createSystemWorker, logJobEvents } from './jobs/queues';

loadDevEnv();

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(JobsModule);
  app.enableShutdownHooks();
  const logger = new Logger('jobs');
  const worker = createSystemWorker();
  worker.on('error', (err) => logger.error(`worker system: ${err.message}`));
  logJobEvents(worker, logger);
  await worker.waitUntilReady();
  logger.log('worker "system" conectado ao Redis');

  const shutdown = async (): Promise<void> => {
    await worker.close();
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
