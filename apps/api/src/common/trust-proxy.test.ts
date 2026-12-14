import { describe, expect, it } from 'vitest';
import { parseTrustProxy } from './trust-proxy';

describe('parseTrustProxy', () => {
  it('vazio, ausente e 0 → desligado', () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy('')).toBe(false);
    expect(parseTrustProxy('  ')).toBe(false);
    expect(parseTrustProxy('0')).toBe(false);
  });
  it('número de saltos', () => {
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy(' 2 ')).toBe(2);
  });
  it('recusa valores que confiam em qualquer X-Forwarded-For', () => {
    for (const v of ['true', 'loopback', '-1', '1.5', '100', '0.0.0.0/0']) {
      expect(() => parseTrustProxy(v)).toThrow(/TRUST_PROXY/);
    }
  });
});
