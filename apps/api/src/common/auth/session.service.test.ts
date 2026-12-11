import { JwtService } from '@nestjs/jwt';
import { describe, expect, it } from 'vitest';
import { cookieOptions, requireJwtSecret, SessionService } from './session.service';

describe('requireJwtSecret', () => {
  it('recusa ausente, vazio e com menos de 32 caracteres', () => {
    expect(() => requireJwtSecret({})).toThrow(/JWT_SECRET/);
    expect(() => requireJwtSecret({ JWT_SECRET: '' })).toThrow(/JWT_SECRET/);
    expect(() => requireJwtSecret({ JWT_SECRET: 'x'.repeat(31) })).toThrow(/JWT_SECRET/);
  });
  it('aceita 32 ou mais', () => {
    expect(requireJwtSecret({ JWT_SECRET: 'x'.repeat(32) })).toBe('x'.repeat(32));
  });
});

describe('cookieOptions', () => {
  it('httpOnly, lax, path / e secure só com COOKIE_SECURE=true', () => {
    expect(cookieOptions({})).toEqual({ httpOnly: true, sameSite: 'lax', secure: false, path: '/' });
    expect(cookieOptions({ COOKIE_SECURE: 'true' }).secure).toBe(true);
    expect(cookieOptions({ COOKIE_SECURE: '1' }).secure).toBe(false);
  });
});

describe('SessionService.verify', () => {
  const secret = 'x'.repeat(40);
  const jwt = new JwtService({ secret });
  const svc = new SessionService(jwt);

  it('aceita HS256 com payload válido', async () => {
    const t = await jwt.signAsync({ sub: 'u1', role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
    expect(await svc.verify(t)).toMatchObject({ sub: 'u1', role: 'STUDENT', sv: 0 });
  });
  it('recusa outro algoritmo, assinatura errada, expirado e payload incompleto', async () => {
    const hs512 = await jwt.signAsync({ sub: 'u1', role: 'STUDENT', sv: 0 }, { algorithm: 'HS512', expiresIn: '1h' });
    expect(await svc.verify(hs512)).toBeNull();
    const other = new JwtService({ secret: 'y'.repeat(40) });
    expect(await svc.verify(await other.signAsync({ sub: 'u1', role: 'STUDENT', sv: 0 }, { algorithm: 'HS256' }))).toBeNull();
    expect(await svc.verify(await jwt.signAsync({ sub: 'u1', role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: -10 }))).toBeNull();
    expect(await svc.verify(await jwt.signAsync({ sub: 'u1', role: 'STUDENT' }, { algorithm: 'HS256' }))).toBeNull();
    expect(await svc.verify('lixo')).toBeNull();
  });
});
