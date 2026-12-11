import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './errors';
import { parseTrustProxy } from './trust-proxy';

/** Configuração HTTP comum ao `main.ts` e aos testes e2e (mesmo comportamento nos dois). */
export function configureApp(app: INestApplication): void {
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  const express = app.getHttpAdapter().getInstance() as { set(key: string, value: unknown): void };
  express.set('trust proxy', trustProxy);
  app.use(cookieParser());
  app.useGlobalFilters(new ApiExceptionFilter());
}
