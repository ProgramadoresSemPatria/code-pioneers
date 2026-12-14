import { createHash, timingSafeEqual } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import { ApiExceptionFilter } from './errors';
import { parseTrustProxy } from './trust-proxy';
import { cspReportBody, isCspReportRequest } from '../csp-report/csp-report';

/** Configuração HTTP comum ao `main.ts` e aos testes e2e (mesmo comportamento nos dois). */
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

function hasBody(req: Request): boolean {
  const length = req.headers['content-length'];
  return (length !== undefined && length !== '0') || req.headers['transfer-encoding'] !== undefined;
}

/**
 * A API só aceita JSON no corpo: qualquer outro tipo é recusado antes dos parsers (sem urlencoded).
 * Exceção: `POST /csp-report` com os tipos de relatório da CSP, lidos pelo `cspReportBody` (ADR 0030).
 */
export function jsonOnly(req: Request, res: Response, next: NextFunction): void {
  if (isCspReportRequest(req)) {
    next();
    return;
  }
  if (BODY_METHODS.has(req.method) && hasBody(req) && !req.is('application/json')) {
    res
      .status(415)
      .json({
        error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Envie o corpo como application/json.' },
      });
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
/** Prefixo do segredo fixo (público no repo) usado só nos E2E do web; nunca vale em produção. */
export const E2E_SECRET_PREFIX = 'e2e-only-';

/**
 * `PROXY_SHARED_SECRET`: em produção é obrigatório (mín. 32 caracteres), senão a API não sobe (ADR 0020).
 * Em produção também recusa o prefixo `e2e-only-` (segredo de teste público).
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
  if (env.NODE_ENV === 'production' && secret?.toLowerCase().startsWith(E2E_SECRET_PREFIX)) {
    throw new Error(
      'PROXY_SHARED_SECRET é um segredo de teste (prefixo e2e-only-), público no repositório: em produção use um valor aleatório (ex.: openssl rand -hex 32).',
    );
  }
  return secret ? secret : undefined;
}

/**
 * `PUBLIC_WEB_URL`: base dos links do certificado (liberação, QR do PDF). Em produção é obrigatória e
 * em https, senão a API não sobe (issue #41): sem isso o token iria num link para localhost.
 * Fora de produção, o padrão é http://localhost:3000. Nunca inclui o valor na mensagem.
 */
export function resolvePublicWebUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env.PUBLIC_WEB_URL?.trim();
  if (env.NODE_ENV === 'production') {
    const invalid = new Error(
      'PUBLIC_WEB_URL ausente ou inválida: em produção informe só a URL pública do web em https://, sem credenciais, query nem fragmento.',
    );
    if (!url) throw invalid;
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw invalid;
    }
    if (
      parsed.protocol !== 'https:' ||
      !parsed.hostname ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      throw invalid;
    }
    return (parsed.origin + parsed.pathname).replace(/\/+$/, '');
  }
  return (url || 'http://localhost:3000').replace(/\/+$/, '');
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
      res
        .status(403)
        .json({ error: { code: 'PROXY_REQUIRED', message: 'Acesso permitido só pelo site.' } });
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
  resolvePublicWebUrl(); // falha cedo em produção, no boot
  app.use(noStore);
  app.use(cspReportBody);
  app.use(jsonOnly);
  app.use(cookieParser());
  app.useGlobalFilters(new ApiExceptionFilter());
}
