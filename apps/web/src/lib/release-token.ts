// Token do link de liberação: vive no fragmento da URL (ADR 0027), que o navegador não envia ao servidor.
// Este módulo só lê o fragmento e guarda o token por pouco tempo no sessionStorage (ida ao login).

export const RELEASE_PATH = '/certificado/liberar';
export const RELEASE_TOKEN_KEY = 'cp_release_token';

// 32 bytes em base64url, sem preenchimento.
export const RELEASE_TOKEN_TTL_MS = 15 * 60_000;

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** `location.hash` (com ou sem `#`) → token válido, ou null. */
export function parseReleaseHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  return TOKEN.test(raw) ? raw : null;
}

/** Guarda o token para depois do login. Storage indisponível (modo privado, cota): devolve false. */
export function stashReleaseToken(token: string, store: Store, now = Date.now()): boolean {
  try {
    store.setItem(RELEASE_TOKEN_KEY, JSON.stringify({ t: token, exp: now + RELEASE_TOKEN_TTL_MS }));
    return true;
  } catch {
    return false;
  }
}

/** Lê e apaga o token guardado. Expirado, malformado ou sem o formato do token: descartado. */
export function takeReleaseToken(store: Store, now = Date.now()): string | null {
  try {
    const value = store.getItem(RELEASE_TOKEN_KEY);
    store.removeItem(RELEASE_TOKEN_KEY);
    if (value === null) return null;
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { t, exp } = parsed as { t?: unknown; exp?: unknown };
    if (typeof t !== 'string' || typeof exp !== 'number' || !(exp > now)) return null;
    return TOKEN.test(t) ? t : null;
  } catch {
    return null;
  }
}

/** Logout: não deixa token para trás na aba. */
export function clearReleaseToken(store: Store): void {
  try {
    store.removeItem(RELEASE_TOKEN_KEY);
  } catch {
    // storage indisponível: nada a limpar
  }
}
