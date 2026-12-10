export const PRIVATE_PREFIXES = [
  '/painel',
  '/trilhas',
  '/aulas',
  '/avaliacao',
  '/resultado',
  '/certificado',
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

/** Aceita só caminhos internos; qualquer outra coisa cai no fallback. */
export function safeNext(raw: string | null | undefined, fallback = '/painel'): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return fallback;
  try {
    if (new URL(raw, 'http://x').origin !== 'http://x') return fallback;
  } catch {
    return fallback;
  }
  return raw;
}
