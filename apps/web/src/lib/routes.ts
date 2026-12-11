export const PRIVATE_PREFIXES = [
  '/painel',
  '/trilhas',
  '/aulas',
  '/avaliacao',
  '/resultado',
  '/certificado',
  '/conta',
] as const;

function isPrivate(pathname: string): boolean {
  return PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

/** null = segue; { redirect } = privada sem sessão. */
export function routeDecision(
  pathname: string,
  search: string,
  hasSession: boolean,
): { redirect: string } | null {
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
