import { describe, expect, it } from 'vitest';
import { apiErrorSchema, loginSchema, registerSchema, userDtoSchema } from '../../src/dto/auth.ts';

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
