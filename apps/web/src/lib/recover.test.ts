import { describe, expect, it } from 'vitest';
import { normalizeRecoveryCode, recoverSchema } from '@/lib/recover';

describe('normalizeRecoveryCode', () => {
  it('aceita minúsculas e espaços', () => {
    expect(normalizeRecoveryCode('abcd efgh jkmn')).toBe('ABCD-EFGH-JKMN');
  });
  it('aceita sem hífens e com hífens', () => {
    expect(normalizeRecoveryCode('abcdefghjkmn')).toBe('ABCD-EFGH-JKMN');
    expect(normalizeRecoveryCode(' ABCD-EFGH-JKMN ')).toBe('ABCD-EFGH-JKMN');
    expect(normalizeRecoveryCode('0123-4567-89AB')).toBe('0123-4567-89AB');
  });
  it('rejeita tamanho errado', () => {
    expect(normalizeRecoveryCode('ABCD-EFGH-JKM')).toBeNull();
    expect(normalizeRecoveryCode('ABCD-EFGH-JKMNP')).toBeNull();
    expect(normalizeRecoveryCode('')).toBeNull();
  });
  it('rejeita caractere fora do alfabeto Crockford (I, L, O, U)', () => {
    for (const c of ['U', 'I', 'L', 'O']) {
      expect(normalizeRecoveryCode(`ABCD-EFGH-JKM${c}`)).toBeNull();
    }
  });
  it('rejeita símbolos', () => {
    expect(normalizeRecoveryCode('ABCD-EFGH-JK!N')).toBeNull();
  });
});

describe('recoverSchema', () => {
  const ok = { email: '  Ada@Exemplo.COM ', recoveryCode: 'abcd efgh jkmn', newPassword: 'senha-forte-1' };
  it('normaliza e-mail e código', () => {
    expect(recoverSchema.parse(ok)).toEqual({
      email: 'ada@exemplo.com',
      recoveryCode: 'ABCD-EFGH-JKMN',
      newPassword: 'senha-forte-1',
    });
  });
  it('aponta o campo de cada problema', () => {
    const r = recoverSchema.safeParse({ email: 'x', recoveryCode: 'abc', newPassword: '1234567' });
    if (r.success) throw new Error('esperava falha');
    expect(r.error.issues.map((i) => i.path[0]).sort()).toEqual(['email', 'newPassword', 'recoveryCode']);
  });
  it('senha vai de 8 a 128', () => {
    expect(recoverSchema.safeParse({ ...ok, newPassword: 'a'.repeat(128) }).success).toBe(true);
    expect(recoverSchema.safeParse({ ...ok, newPassword: 'a'.repeat(129) }).success).toBe(false);
  });
});
