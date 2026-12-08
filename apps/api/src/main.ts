import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { loadDevEnv } from './common/load-dev-env';
import { AppModule } from './app.module';

loadDevEnv();

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 4000);
}

void bootstrap();
