import argon2 from 'argon2';
import { describe, expect, it } from 'vitest';
import { normalizeRecoveryCode, recoveryCodeSchema } from '@cp/shared/dto/auth';
import { createRecoveryCode, generateRecoveryCode } from './recovery-code';

describe('generateRecoveryCode', () => {
  it('formato XXXX-XXXX-XXXX no alfabeto Crockford', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateRecoveryCode();
      expect(recoveryCodeSchema.safeParse(code).success).toBe(true);
      expect(normalizeRecoveryCode(code)).toBe(code);
    }
  });

  it('usa os 32 símbolos de forma aproximadamente uniforme', () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 4000; i++) {
      for (const ch of generateRecoveryCode().replaceAll('-', '')) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
    expect(counts.size).toBe(32);
    const total = 4000 * 12;
    for (const n of counts.values()) expect(Math.abs(n / total - 1 / 32)).toBeLessThan(0.006);
  });

  it('não repete (60 bits)', () => {
    expect(new Set(Array.from({ length: 500 }, generateRecoveryCode)).size).toBe(500);
  });
});

describe('createRecoveryCode', () => {
  it('o hash é argon2id do código normalizado e não contém o código', async () => {
    const { code, hash } = await createRecoveryCode();
    expect(hash).toMatch(/^\$argon2id\$/);
    expect(hash).not.toContain(code);
    expect(await argon2.verify(hash, code)).toBe(true);
    expect(await argon2.verify(hash, 'ABCD-EFGH-JKMN')).toBe(false);
  });
});
