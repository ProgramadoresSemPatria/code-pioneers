// Token do link de liberação: vive no fragmento da URL (ADR 0027), que o navegador não envia ao servidor.
// Este módulo só lê o fragmento e guarda o token por pouco tempo no sessionStorage (ida ao login).

export const RELEASE_PATH = '/certificado/liberar';
export const RELEASE_TOKEN_KEY = 'cp_release_token';

// 32 bytes em base64url, sem preenchimento.
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** `location.hash` (com ou sem `#`) → token válido, ou null. */
export function parseReleaseHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  return TOKEN.test(raw) ? raw : null;
}

/** Guarda o token para depois do login. Storage indisponível (modo privado, cota): devolve false. */
export function stashReleaseToken(token: string, store: Store): boolean {
  try {
    store.setItem(RELEASE_TOKEN_KEY, token);
    return true;
  } catch {
    return false;
  }
}

/** Lê e apaga o token guardado. Valor que não tem o formato do token é descartado. */
export function takeReleaseToken(store: Store): string | null {
  try {
    const value = store.getItem(RELEASE_TOKEN_KEY);
    store.removeItem(RELEASE_TOKEN_KEY);
    return value !== null && TOKEN.test(value) ? value : null;
  } catch {
    return null;
  }
}
