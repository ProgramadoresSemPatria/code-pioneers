import { describe, expect, it } from 'vitest';
import { deriveVariantSeed } from './variant-seed';

describe('deriveVariantSeed', () => {
  it('devolve o mesmo número para a mesma combinação (secret, assessmentId)', () => {
    const first = deriveVariantSeed('segredo-teste', 'assessment-1');
    const second = deriveVariantSeed('segredo-teste', 'assessment-1');

    expect(first).toBe(second);
  });

  it('devolve números diferentes quando secret ou assessmentId mudam', () => {
    const base = deriveVariantSeed('segredo-teste', 'assessment-1');

    expect(deriveVariantSeed('outro-segredo', 'assessment-1')).not.toBe(base);
    expect(deriveVariantSeed('segredo-teste', 'assessment-2')).not.toBe(base);
  });

  it('retorna inteiro no intervalo [0, 2^31 - 1]', () => {
    for (let i = 0; i < 50; i += 1) {
      const seed = deriveVariantSeed('segredo-teste', `assessment-${i}`);
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThan(2 ** 31);
    }
  });

  it('lança erro quando secret ou assessmentId está vazio', () => {
    expect(() => deriveVariantSeed('', 'assessment-1')).toThrow();
    expect(() => deriveVariantSeed('segredo-teste', '')).toThrow();
  });
});
