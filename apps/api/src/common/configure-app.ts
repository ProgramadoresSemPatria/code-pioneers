import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './errors';
import { parseTrustProxy } from './trust-proxy';

/** Configuração HTTP comum ao `main.ts` e aos testes e2e (mesmo comportamento nos dois). */
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

function hasBody(req: Request): boolean {
  const length = req.headers['content-length'];
  return (length !== undefined && length !== '0') || req.headers['transfer-encoding'] !== undefined;
}

/** A API só aceita JSON no corpo: qualquer outro tipo é recusado antes dos parsers (sem urlencoded). */
export function jsonOnly(req: Request, res: Response, next: NextFunction): void {
  if (BODY_METHODS.has(req.method) && hasBody(req) && !req.is('application/json')) {
    res
      .status(415)
      .json({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Envie o corpo como application/json.' } });
    return;
  }
  next();
}

/** Respostas com credenciais, códigos e dados do aluno nunca podem ser guardadas em cache. */
export function noStore(req: Request, res: Response, next: NextFunction): void {
  if (
    req.path.startsWith('/auth/') ||
    req.path === '/enrollments' ||
    req.path.startsWith('/enrollments/') ||
    req.path.startsWith('/lessons/') ||
    req.path.startsWith('/comprehension/') ||
    req.path === '/admin/users/recovery-code' ||
    req.path === '/certificates/release' ||
    req.path.startsWith('/verify/')
  ) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
}

export function configureApp(app: INestApplication): void {
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  const express = app.getHttpAdapter().getInstance() as { set(key: string, value: unknown): void };
  express.set('trust proxy', trustProxy);
  app.use(noStore);
  app.use(jsonOnly);
  app.use(cookieParser());
  app.useGlobalFilters(new ApiExceptionFilter());
}
