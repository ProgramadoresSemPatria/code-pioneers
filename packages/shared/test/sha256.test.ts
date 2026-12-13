import { createHash, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/sha256.ts';

const ref = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex');

describe('sha256Hex', () => {
  it('vetores conhecidos', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('bate com node:crypto em tamanhos de borda de bloco e em UTF-8 multibyte', () => {
    for (const n of [1, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 1000]) {
      const s = randomBytes(n).toString('base64').slice(0, n);
      expect(sha256Hex(s)).toBe(ref(s));
    }
    const u = 'ação 日本語 😀 — “aspas”';
    expect(sha256Hex(u)).toBe(ref(u));
  });
});
