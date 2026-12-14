// Encaminhamento de /api/* e /.well-known/* para a API (ADR 0020). Funções puras, sem Next, testáveis.

export const PROXY_HEADER = 'x-proxy-auth';

/**
 * `requireHttps` (produção na Vercel): a API_URL é obrigatória e só em https://; sem padrão de localhost.
 * Fora de produção aceita http:// para o dev local.
 */
export function resolveApiUrl(raw: string | undefined, requireHttps = false): string {
  const invalid = () =>
    new Error(
      requireHttps
        ? 'API_URL inválida: em produção use uma URL absoluta https:// sem usuário/senha, ?query ou #hash (ex.: https://api.exemplo.com).'
        : 'API_URL inválida: use uma URL absoluta http:// ou https:// sem usuário/senha, ?query ou #hash (ex.: https://api.exemplo.com).',
    );
  if (requireHttps && !raw?.trim()) throw invalid();
  const value = raw?.trim() || 'http://localhost:4000';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid();
  }
  if (url.protocol !== 'https:' && (requireHttps || url.protocol !== 'http:')) throw invalid();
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

const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

/** IPv4 ou IPv6 simples (sem zona, sem porta, sem colchetes). Qualquer outra coisa é inválida. */
export function parseClientIp(raw: string | null | undefined): string | null {
  const v = raw?.trim();
  if (!v || v.length > 45) return null;
  if (IPV4.test(v)) return v;
  if (!v.includes(':') || !/^[0-9a-fA-F:.]+$/.test(v)) return null;
  try {
    new URL(`http://[${v}]/`);
    return v;
  } catch {
    return null;
  }
}

// Headers de IP que o cliente pode forjar: nunca seguem para a API.
const CLIENT_IP_HEADERS = ['x-forwarded-for', 'forwarded', 'x-real-ip', 'x-client-ip'];
// O Referer do navegador pode trazer URL com token (ex.: link de liberação); a API não precisa dele.
const DROPPED_HEADERS = ['referer'];

/**
 * Cópia dos headers do cliente sem `x-proxy-auth` forjado, com o segredo do servidor quando definido.
 *
 * IP do cliente: lido ANTES de apagar os headers e reenviado só em `x-client-ip`. Fonte: `x-real-ip`,
 * que a Vercel define e sobrescreve (o valor do cliente não passa); fallback: primeiro valor de
 * `x-forwarded-for`, também da Vercel. ISSO DEPENDE de a Vercel sobrescrever esses headers: fora dela,
 * quem hospeda precisa garantir o mesmo, ou o IP pode ser forjado. `NextRequest.ip` não existe mais
 * no Next 16 e `@vercel/functions` não está instalado. Sem segredo, a API ignora `x-client-ip`: não enviamos.
 */
export function buildApiHeaders(incoming: Headers, secret: string | undefined): Headers {
  const ip = parseClientIp(
    incoming.get('x-real-ip') ?? incoming.get('x-forwarded-for')?.split(',')[0],
  );
  const headers = new Headers(incoming);
  headers.delete(PROXY_HEADER);
  for (const h of [...CLIENT_IP_HEADERS, ...DROPPED_HEADERS]) headers.delete(h);
  const s = secret?.trim();
  if (s) {
    headers.set(PROXY_HEADER, s);
    if (ip) headers.set('x-client-ip', ip);
  }
  return headers;
}
