import { describe, expect, it } from 'vitest';
import {
  clearReleaseToken,
  parseReleaseHash,
  RELEASE_TOKEN_KEY,
  stashReleaseToken,
  takeReleaseToken,
} from '@/lib/release-token';

const token = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';

function fakeStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('parseReleaseHash', () => {
  it('aceita # + 43 caracteres base64url', () => {
    expect(parseReleaseHash(`#${token}`)).toBe(token);
    expect(parseReleaseHash(token)).toBe(token);
    expect(parseReleaseHash(`#${'a-_'.repeat(14)}ab`.slice(0, 44))).not.toBeNull();
  });
  it.each(['', '#', `#${token.slice(1)}`, `#${token}A`, `#${token.slice(1)}!`, `#${token}&x=1`, `##${token}`, `#${token} `])(
    'recusa %j',
    (h) => {
      expect(parseReleaseHash(h)).toBeNull();
    },
  );
});

describe('sessionStorage do token', () => {
  it('guarda e consome uma vez só (apaga ao ler)', () => {
    const s = fakeStore();
    expect(stashReleaseToken(token, s)).toBe(true);
    expect((JSON.parse(s.data.get(RELEASE_TOKEN_KEY) ?? '') as { t: string }).t).toBe(token);
    expect(takeReleaseToken(s)).toBe(token);
    expect(s.data.size).toBe(0);
    expect(takeReleaseToken(s)).toBeNull();
  });
  it.each(['lixo', '{"t":1,"exp":9999999999999}', JSON.stringify({ t: 'curto', exp: 9999999999999 }), JSON.stringify({ t: token }), 'null', token])(
    'valor malformado %j é descartado e apagado',
    (v) => {
      const s = fakeStore({ [RELEASE_TOKEN_KEY]: v });
      expect(takeReleaseToken(s)).toBeNull();
      expect(s.data.size).toBe(0);
    },
  );
  it('guarda {t, exp} com validade de 15 minutos', () => {
    const s = fakeStore();
    stashReleaseToken(token, s, 1000);
    expect(JSON.parse(s.data.get(RELEASE_TOKEN_KEY) ?? '')).toEqual({ t: token, exp: 1000 + 15 * 60_000 });
  });
  it('expirado é recusado e apagado; dentro do prazo é aceito', () => {
    const s = fakeStore();
    stashReleaseToken(token, s, 1000);
    expect(takeReleaseToken(s, 1000 + 15 * 60_000)).toBeNull();
    expect(s.data.size).toBe(0);
    stashReleaseToken(token, s, 1000);
    expect(takeReleaseToken(s, 1000 + 15 * 60_000 - 1)).toBe(token);
  });
  it('clearReleaseToken apaga e tolera storage com erro', () => {
    const s = fakeStore({ [RELEASE_TOKEN_KEY]: 'x' });
    clearReleaseToken(s);
    expect(s.data.size).toBe(0);
    expect(() =>
      clearReleaseToken({
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => {
          throw new Error('x');
        },
      }),
    ).not.toThrow();
  });
  it('storage que lança erro não quebra', () => {
    const boom = {
      getItem: () => {
        throw new Error('x');
      },
      setItem: () => {
        throw new Error('x');
      },
      removeItem: () => {
        throw new Error('x');
      },
    };
    expect(stashReleaseToken(token, boom)).toBe(false);
    expect(takeReleaseToken(boom)).toBeNull();
  });
});
