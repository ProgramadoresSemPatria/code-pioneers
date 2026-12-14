import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { loadDevEnv } from './common/load-dev-env';
import { AppModule } from './app.module';
import { configureApp } from './common/configure-app';

loadDevEnv();

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  app.enableShutdownHooks();
  await app.listen(process.env.PORT ?? 4000);
}

void bootstrap();
