export const PRIVATE_PREFIXES = [
  '/painel',
  '/trilhas',
  '/aulas',
  '/avaliacao',
  '/resultado',
  '/certificado',
  '/conta',
] as const;

// O token do link de liberação vem no fragmento (ADR 0029), que o servidor nunca vê e que um redirect
// do proxy perderia. A página fica pública e o cliente guarda o token e manda ao login (a API valida a sessão).
const PUBLIC_EXCEPTIONS = ['/certificado/liberar'];

function isPrivate(pathname: string): boolean {
  if (PUBLIC_EXCEPTIONS.includes(pathname)) return false;
  return PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** Direciona quem tem o cookie ao painel e protege as rotas privadas. */
export function routeDecision(
  pathname: string,
  search: string,
  hasSession: boolean,
): { redirect: string } | null {
  if (hasSession && pathname === '/') return { redirect: '/painel' };
  if (hasSession || !isPrivate(pathname)) return null;
  return { redirect: `/login?next=${encodeURIComponent(pathname + search)}` };
}

const AUTH_ROUTES = ['/login', '/cadastro', '/recuperar-senha'];

function isAuthRoute(raw: string): boolean {
  return AUTH_ROUTES.some((p) => new RegExp(`^${p}(?:[/?#]|$)`).test(raw));
}

/** Aceita só caminhos internos; qualquer outra coisa cai no fallback. */
export function safeNext(raw: string | null | undefined, fallback = '/painel'): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) return fallback;
  if (/[\\\p{Cc}]/u.test(raw)) return fallback;
  if (isAuthRoute(raw)) return fallback; // evita laço login -> login
  try {
    const url = new URL(raw, 'http://x');
    if (url.origin !== 'http://x') return fallback;
    if (isAuthRoute(url.pathname)) return fallback; // '/./login', '/a/../login'
  } catch {
    return fallback;
  }
  return raw;
}
