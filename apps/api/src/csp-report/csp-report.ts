import type { NextFunction, Request, Response } from 'express';
import { redactSensitiveText } from '../common/redact-log';

/** Relatório de violação da CSP do web (ADR 0030). O navegador envia para /api/csp-report; o proxy repassa. */
export const CSP_REPORT_PATH = '/csp-report';
export const CSP_REPORT_TYPES = ['application/csp-report', 'application/reports+json'];
export const CSP_REPORT_MAX_BYTES = 10 * 1024;
const MAX_VIOLATIONS = 10;

export interface CspViolation {
  directive: string;
  blocked: string;
  document: string;
  disposition: 'enforce' | 'report' | 'unknown';
}

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

function directiveOf(effective: unknown, violated: unknown): string {
  const raw = str(effective) ?? str(violated)?.trim().split(/\s+/)[0];
  return raw && /^[a-z-]{1,40}$/.test(raw) ? raw : 'unknown';
}

/** Só a origem (http/https) ou o nome do esquema/palavra-chave; nunca o caminho nem a query. */
function blockedOf(v: unknown): string {
  const raw = str(v)?.trim();
  if (!raw) return 'unknown';
  if (/^[a-z-]{1,32}$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin;
    const scheme = url.protocol.slice(0, -1);
    return /^[a-z][a-z0-9+.-]{0,31}$/.test(scheme) ? scheme : 'other';
  } catch {
    return 'other';
  }
}

/** Só o caminho, sem query nem fragmento, com o token da liberação mascarado. */
function documentOf(v: unknown): string {
  const raw = str(v);
  if (!raw) return 'unknown';
  try {
    return redactSensitiveText(new URL(raw).pathname).slice(0, 200);
  } catch {
    return 'unknown';
  }
}

function dispositionOf(v: unknown): CspViolation['disposition'] {
  return v === 'enforce' || v === 'report' ? v : 'unknown';
}

/**
 * Resume o corpo do relatório (formato `csp-report` antigo ou Reporting API) em campos fechados:
 * nada do que o navegador mandou vai cru para o log (sem IP, query, token ou dado pessoal).
 */
export function summarizeCspReports(body: unknown): CspViolation[] {
  if (isDict(body) && isDict(body['csp-report'])) {
    const r = body['csp-report'];
    return [
      {
        directive: directiveOf(r['effective-directive'], r['violated-directive']),
        blocked: blockedOf(r['blocked-uri']),
        document: documentOf(r['document-uri']),
        disposition: dispositionOf(r.disposition),
      },
    ];
  }
  if (!Array.isArray(body)) return [];
  return body
    .filter((item): item is Dict => isDict(item) && item.type === 'csp-violation' && isDict(item.body))
    .slice(0, MAX_VIOLATIONS)
    .map((item) => {
      const r = item.body as Dict;
      return {
        directive: directiveOf(r.effectiveDirective, r.violatedDirective),
        blocked: blockedOf(r.blockedURL),
        document: documentOf(r.documentURL),
        disposition: dispositionOf(r.disposition),
      };
    });
}

export function isCspReportRequest(req: Request): boolean {
  return req.method === 'POST' && req.path === CSP_REPORT_PATH && Boolean(req.is(CSP_REPORT_TYPES));
}

function reject(res: Response, status: number, code: string, message: string): void {
  if (!res.headersSent) res.status(status).json({ error: { code, message } });
}

/**
 * Lê o corpo dos tipos de relatório da CSP (que o parser JSON padrão ignora), com limite de tamanho.
 * Vem antes do `jsonOnly`, que libera só esta rota com estes tipos.
 */
export function cspReportBody(req: Request, res: Response, next: NextFunction): void {
  if (!isCspReportRequest(req)) {
    next();
    return;
  }
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > CSP_REPORT_MAX_BYTES) {
    reject(res, 413, 'PAYLOAD_TOO_LARGE', 'Relatório grande demais.');
    req.resume();
    return;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  let done = false;
  req.on('data', (chunk: Buffer) => {
    if (done) return;
    size += chunk.length;
    if (size > CSP_REPORT_MAX_BYTES) {
      done = true;
      reject(res, 413, 'PAYLOAD_TOO_LARGE', 'Relatório grande demais.');
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (done) return;
    done = true;
    try {
      req.body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    } catch {
      reject(res, 400, 'VALIDATION_ERROR', 'Relatório inválido.');
      return;
    }
    (req as Request & { _body?: boolean })._body = true;
    next();
  });
  req.on('error', () => {
    if (done) return;
    done = true;
    reject(res, 400, 'VALIDATION_ERROR', 'Relatório inválido.');
  });
}
