import { describe, expect, it } from 'vitest';
import { comprehensionResultSchema } from '../../src/ai-schemas/comprehension.ts';

describe('ai-schemas/comprehension', () => {
  it('aceita nível inteiro 1..5', () => {
    for (const level of [1, 3, 5]) {
      expect(comprehensionResultSchema.safeParse({ level, feedback: 'ok' }).success).toBe(true);
    }
  });

  it('recusa nível fora da faixa, string e decimal (Foco 1)', () => {
    for (const level of [0, 6, 9, '5', 3.5, null]) {
      expect(comprehensionResultSchema.safeParse({ level, feedback: 'ok' }).success).toBe(false);
    }
  });

  it('limites do feedback e campos extras', () => {
    expect(comprehensionResultSchema.safeParse({ level: 3, feedback: '' }).success).toBe(false);
    expect(
      comprehensionResultSchema.safeParse({ level: 3, feedback: 'x'.repeat(1201) }).success,
    ).toBe(false);
    expect(
      comprehensionResultSchema.safeParse({ level: 3, feedback: 'ok', nota: 10 }).success,
    ).toBe(false);
  });
});
