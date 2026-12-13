// Encaminhamento de /api/* e /.well-known/* para a API (ADR 0020). Funções puras, sem Next, testáveis.

export const PROXY_HEADER = 'x-proxy-auth';

export function resolveApiUrl(raw: string | undefined): string {
  const value = raw?.trim() || 'http://localhost:4000';
  const invalid = () =>
    new Error(
      'API_URL inválida: use uma URL absoluta http:// ou https:// sem usuário/senha, ?query ou #hash (ex.: https://api.exemplo.com).',
    );
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid();
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw invalid();
  if (url.username || url.password || url.search || url.hash) throw invalid();
  return value.replace(/\/+$/, '');
}

/** Decodifica segmentos de forma segura: `%2e%2e` conta como `..`. Retorna null se malformado. */
function normalizeSegments(path: string): string[] | null {
  const out: string[] = [];
  for (const raw of path.split('/')) {
    let seg: string;
    try {
      seg = decodeURIComponent(raw);
    } catch {
      return null;
    }
    if (seg.includes('/') || seg.includes('\\')) return null;
    if (seg === '' || seg === '.') continue;
    if (seg === '..') return null;
    out.push(raw);
  }
  return out;
}

/**
 * Destino na API para um pathname do web, ou null se o caminho não é da API.
 * `/api/x?y=1` -> `${apiUrl}/x?y=1`; `/.well-known/x` -> `${apiUrl}/.well-known/x`.
 * Qualquer `..` (inclusive codificado) é recusado: nunca sai do prefixo.
 */
export function apiDestination(pathname: string, search: string, apiUrl: string): string | null {
  let rest: string;
  let prefix = '';
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    rest = pathname.slice('/api'.length);
  } else if (pathname === '/.well-known' || pathname.startsWith('/.well-known/')) {
    rest = pathname.slice('/.well-known'.length);
    prefix = '/.well-known';
  } else {
    return null;
  }
  const segs = normalizeSegments(rest);
  if (!segs) return null;
  const path = segs.length ? `/${segs.join('/')}` : '';
  return `${apiUrl}${prefix}${path}${search}`;
}

export function isApiPath(pathname: string): boolean {
  return (
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/.well-known' ||
    pathname.startsWith('/.well-known/')
  );
}

/** Cópia dos headers do cliente sem `x-proxy-auth` forjado, com o segredo do servidor quando definido. */
export function buildApiHeaders(incoming: Headers, secret: string | undefined): Headers {
  const headers = new Headers(incoming);
  headers.delete(PROXY_HEADER);
  const s = secret?.trim();
  if (s) headers.set(PROXY_HEADER, s);
  return headers;
}
