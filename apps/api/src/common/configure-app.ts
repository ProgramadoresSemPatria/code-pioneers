import { createHash, timingSafeEqual } from 'node:crypto';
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
    req.path.startsWith('/admin/') ||
    req.path === '/certificates/release' ||
    req.path.startsWith('/verify/')
  ) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
}

export const PROXY_AUTH_HEADER = 'x-proxy-auth';
export const MIN_PROXY_SECRET_LENGTH = 32;

/**
 * `PROXY_SHARED_SECRET`: em produção é obrigatório (mín. 32 caracteres), senão a API não sobe (ADR 0020).
 * Fora de produção, ausente = middleware desligado. Nunca inclui o valor na mensagem.
 */
export function resolveProxySecret(env: NodeJS.ProcessEnv = process.env): string | undefined {
  // O web também aplica trim: um espaço ou quebra de linha colado no painel não pode gerar 403 em tudo.
  const secret = env.PROXY_SHARED_SECRET?.trim();
  if (env.NODE_ENV === 'production' && (!secret || secret.length < MIN_PROXY_SECRET_LENGTH)) {
    throw new Error(
      `PROXY_SHARED_SECRET ausente ou curta: em produção use um valor aleatório com pelo menos ${MIN_PROXY_SECRET_LENGTH} caracteres (ex.: openssl rand -hex 32).`,
    );
  }
  return secret ? secret : undefined;
}

const sha256 = (v: string): Buffer => createHash('sha256').update(v).digest();

/** Exige o header secreto do proxy do web (exceto GET /health). Comparação em tempo constante sobre hashes. */
export function requireProxySecret(secret: string) {
  const expected = sha256(secret);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === 'GET' && req.path === '/health') {
      next();
      return;
    }
    const header = req.headers[PROXY_AUTH_HEADER];
    const received = typeof header === 'string' ? header : '';
    if (typeof header !== 'string' || !timingSafeEqual(sha256(received), expected)) {
      res.status(403).json({ error: { code: 'PROXY_REQUIRED', message: 'Acesso permitido só pelo site.' } });
      return;
    }
    next();
  };
}

export function configureApp(app: INestApplication): void {
  const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
  const express = app.getHttpAdapter().getInstance() as { set(key: string, value: unknown): void };
  express.set('trust proxy', trustProxy);
  const proxySecret = resolveProxySecret();
  if (proxySecret) app.use(requireProxySecret(proxySecret));
  app.use(noStore);
  app.use(jsonOnly);
  app.use(cookieParser());
  app.useGlobalFilters(new ApiExceptionFilter());
}
