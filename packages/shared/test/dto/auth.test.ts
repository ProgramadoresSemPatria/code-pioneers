import { describe, expect, it } from 'vitest';
import {
  adminRecoveryCodeSchema,
  apiErrorSchema,
  emailSchema,
  loginSchema,
  normalizeRecoveryCode,
  recoverResponseSchema,
  recoverSchema,
  recoveryCodeSchema,
  regenerateRecoveryCodeSchema,
  registerResponseSchema,
  registerSchema,
  userDtoSchema,
} from '../../src/dto/auth.ts';

const ok = { name: 'Ana Silva', email: 'ana@example.com', password: 'senha-forte-1' };

describe('dto/auth', () => {
  it('registerSchema: válido, limites e extras', () => {
    expect(registerSchema.safeParse(ok).success).toBe(true);
    expect(registerSchema.safeParse({ ...ok, name: 'A' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...ok, name: 'A'.repeat(81) }).success).toBe(false);
    expect(registerSchema.safeParse({ ...ok, email: 'nao-e-email' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...ok, password: '1234567' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...ok, password: 'x'.repeat(129) }).success).toBe(false);
    expect(registerSchema.safeParse({ ...ok, role: 'ADMIN' }).success).toBe(false);
  });

  it('loginSchema', () => {
    expect(loginSchema.safeParse({ email: ok.email, password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: ok.email }).success).toBe(false);
    expect(loginSchema.safeParse({ email: ok.email, password: 'x', extra: 1 }).success).toBe(false);
  });

  it('userDtoSchema não aceita passwordHash nem papel desconhecido', () => {
    const u = { id: 'u1', name: 'Ana', email: ok.email, role: 'STUDENT' };
    expect(userDtoSchema.safeParse(u).success).toBe(true);
    expect(userDtoSchema.safeParse({ ...u, passwordHash: 'x' }).success).toBe(false);
    expect(userDtoSchema.safeParse({ ...u, role: 'ROOT' }).success).toBe(false);
  });

  it('apiErrorSchema', () => {
    expect(apiErrorSchema.safeParse({ error: { code: 'X', message: 'm' } }).success).toBe(true);
    expect(apiErrorSchema.safeParse({ error: 'm' }).success).toBe(false);
  });

  it('apiErrorSchema aceita details opcional (string/número/booleano) e segue strict', () => {
    const base = { code: 'X', message: 'm' };
    expect(apiErrorSchema.safeParse({ error: { ...base, details: { remainingAttempts: 4, a: 'b', c: true } } }).success).toBe(true);
    expect(apiErrorSchema.safeParse({ error: { ...base, details: {} } }).success).toBe(true);
    expect(apiErrorSchema.safeParse({ error: { ...base, details: { x: { y: 1 } } } }).success).toBe(false);
    expect(apiErrorSchema.safeParse({ error: { ...base, details: [1] } }).success).toBe(false);
    expect(apiErrorSchema.safeParse({ error: { ...base, extra: 1 } }).success).toBe(false);
  });

  it('normaliza e-mail (trim + minúsculas) no registro e no login', () => {
    const r = registerSchema.parse({ ...ok, email: '  Ana@Example.COM ' });
    expect(r.email).toBe('ana@example.com');
    expect(loginSchema.parse({ email: ' A@B.CO ', password: 'x' }).email).toBe('a@b.co');
  });

  it('name: trim, NFC e recusa caracteres de controle e de formato', () => {
    expect(registerSchema.parse({ ...ok, name: '  Ana  ' }).name).toBe('Ana');
    expect(registerSchema.parse({ ...ok, name: 'Jose\u0301' }).name).toBe('Jos\u00e9');
    for (const name of ['Ana\u202eSilva', 'Ana\u0000X', 'Ana\u200bX', 'Ana\nX']) {
      expect(registerSchema.safeParse({ ...ok, name }).success).toBe(false);
    }
    expect(registerSchema.safeParse({ ...ok, name: ' A ' }).success).toBe(false);
  });
});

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
  it('mapeia O→0 e I/L→1 (Crockford)', () => {
    expect(normalizeRecoveryCode('ABCD-EFGH-JKMO')).toBe('ABCD-EFGH-JKM0');
    expect(normalizeRecoveryCode('abcd-efgh-jkmi')).toBe('ABCD-EFGH-JKM1');
    expect(normalizeRecoveryCode('abcd-efgh-jkml')).toBe('ABCD-EFGH-JKM1');
    expect(normalizeRecoveryCode('oilo-oilo-oilo')).toBe('0110-0110-0110');
  });
  it('rejeita U e símbolos', () => {
    expect(normalizeRecoveryCode('ABCD-EFGH-JKMU')).toBeNull();
    expect(normalizeRecoveryCode('ABCD-EFGH-JK!N')).toBeNull();
  });
  it('rejeita Unicode que viraria ASCII em toUpperCase', () => {
    expect(normalizeRecoveryCode('ſBCD-EFGH-JKMN')).toBeNull();
    expect(normalizeRecoveryCode('ıBCD-EFGH-JKMN')).toBeNull();
  });
  it('rejeita entrada gigante', () => {
    expect(normalizeRecoveryCode('A'.repeat(10_000))).toBeNull();
  });
});

describe('recoverSchema', () => {
  const rec = { email: '  Ada@Exemplo.COM ', recoveryCode: 'abcd efgh jkmn', newPassword: 'senha-forte-1' };
  it('normaliza e-mail e código', () => {
    expect(recoverSchema.parse(rec)).toEqual({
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
  it('senha vai de 8 a 128 e campos extras são recusados', () => {
    expect(recoverSchema.safeParse({ ...rec, newPassword: 'a'.repeat(128) }).success).toBe(true);
    expect(recoverSchema.safeParse({ ...rec, newPassword: 'a'.repeat(129) }).success).toBe(false);
    expect(recoverSchema.safeParse({ ...rec, role: 'ADMIN' }).success).toBe(false);
  });
});

describe('códigos de recuperação nos contratos', () => {
  const u = { id: 'u1', name: 'Ana', email: 'ana@example.com', role: 'STUDENT' as const };
  it('emailSchema normaliza', () => {
    expect(emailSchema.parse(' A@B.CO ')).toBe('a@b.co');
  });
  it('recoveryCodeSchema exige XXXX-XXXX-XXXX normalizado', () => {
    expect(recoveryCodeSchema.safeParse('ABCD-EFGH-JKMN').success).toBe(true);
    expect(recoveryCodeSchema.safeParse('abcd-efgh-jkmn').success).toBe(false);
    expect(recoveryCodeSchema.safeParse('ABCDEFGHJKMN').success).toBe(false);
    expect(recoveryCodeSchema.safeParse('ABCD-EFGH-JKMU').success).toBe(false);
  });
  it('registerResponseSchema = UserDto + recoveryCode, strict', () => {
    expect(registerResponseSchema.safeParse({ ...u, recoveryCode: 'ABCD-EFGH-JKMN' }).success).toBe(true);
    expect(registerResponseSchema.safeParse(u).success).toBe(false);
    expect(registerResponseSchema.safeParse({ ...u, recoveryCode: 'ABCD-EFGH-JKMN', passwordHash: 'x' }).success).toBe(false);
  });
  it('recoverResponseSchema', () => {
    expect(recoverResponseSchema.safeParse({ recoveryCode: 'ABCD-EFGH-JKMN' }).success).toBe(true);
    expect(recoverResponseSchema.safeParse({ recoveryCode: 'ABCD-EFGH-JKMN', x: 1 }).success).toBe(false);
    expect(recoverResponseSchema.safeParse({}).success).toBe(false);
  });
  it('regenerateRecoveryCodeSchema e adminRecoveryCodeSchema', () => {
    expect(regenerateRecoveryCodeSchema.safeParse({ password: 'x' }).success).toBe(true);
    expect(regenerateRecoveryCodeSchema.safeParse({ password: '' }).success).toBe(false);
    expect(regenerateRecoveryCodeSchema.safeParse({ password: 'x'.repeat(129) }).success).toBe(false);
    expect(regenerateRecoveryCodeSchema.safeParse({ password: 'x', a: 1 }).success).toBe(false);
    expect(adminRecoveryCodeSchema.parse({ email: ' A@B.CO ' })).toEqual({ email: 'a@b.co' });
    expect(adminRecoveryCodeSchema.safeParse({ email: 'nao' }).success).toBe(false);
  });
});
