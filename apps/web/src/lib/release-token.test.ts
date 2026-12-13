import { describe, expect, it } from 'vitest';
import {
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
    expect(s.data.get(RELEASE_TOKEN_KEY)).toBe(token);
    expect(takeReleaseToken(s)).toBe(token);
    expect(s.data.size).toBe(0);
    expect(takeReleaseToken(s)).toBeNull();
  });
  it('valor malformado é descartado e apagado', () => {
    const s = fakeStore({ [RELEASE_TOKEN_KEY]: 'lixo' });
    expect(takeReleaseToken(s)).toBeNull();
    expect(s.data.size).toBe(0);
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
