// CSP do web (ADR 0018). Pura: roda no runtime do proxy, sem `node:*`.

/**
 * Destino dos relatórios de violação (ADR 0030): `/api/csp-report`, que o proxy encaminha para a API com o
 * segredo. `report-to` (Reporting API) vale no Chromium; `report-uri` cobre Firefox e Safari.
 */
export const CSP_REPORT_URL = '/api/csp-report';
export const REPORTING_ENDPOINTS = `csp="${CSP_REPORT_URL}"`;

export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

export function buildCsp({ nonce, dev }: { nonce: string; dev: boolean }): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    'frame-src https://www.youtube-nocookie.com',
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `report-uri ${CSP_REPORT_URL}`,
    'report-to csp',
  ].join('; ');
}
