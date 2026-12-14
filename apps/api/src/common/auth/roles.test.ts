import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { AppError } from '../errors';
import type { AuthUser, Role } from './auth-user';
import { Roles, RolesGuard } from './roles';

const user = (role: Role): AuthUser => ({ id: 'u1', name: 'Ana', email: 'ana@example.com', role });

/** Monta um ExecutionContext mínimo: classe e handler reais, para o Reflector ler o metadata do `@Roles`. */
function ctx(cls: new () => object, handler: string, reqUser?: AuthUser): ExecutionContext {
  const proto = cls.prototype as Record<string, (...args: unknown[]) => unknown>;
  return {
    getClass: () => cls,
    getHandler: () => proto[handler],
    switchToHttp: () => ({ getRequest: () => ({ user: reqUser }) }),
  } as unknown as ExecutionContext;
}

function expectForbidden(fn: () => unknown): void {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).getStatus()).toBe(403);
    expect((err as AppError).code).toBe('FORBIDDEN');
    return;
  }
  throw new Error('esperava 403 FORBIDDEN');
}

class SemRoles {
  rota(): void {}
}

class PorHandler {
  @Roles()
  vazio(): void {}

  @Roles('ADMIN')
  admin(): void {}
}

@Roles('STUDENT')
class PorClasse {
  herdada(): void {}

  @Roles('ADMIN')
  sobrescrita(): void {}
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('nega por padrão quando a rota não declara @Roles', () => {
    expectForbidden(() => guard.canActivate(ctx(SemRoles, 'rota', user('ADMIN'))));
  });

  it('nega quando @Roles() vem sem papel', () => {
    expectForbidden(() => guard.canActivate(ctx(PorHandler, 'vazio', user('ADMIN'))));
  });

  it('nega sem usuário na requisição (rota sem JwtGuard antes)', () => {
    expectForbidden(() => guard.canActivate(ctx(PorHandler, 'admin')));
  });

  it('nega papel fora da lista', () => {
    expectForbidden(() => guard.canActivate(ctx(PorHandler, 'admin', user('STUDENT'))));
  });

  it('libera papel da lista', () => {
    expect(guard.canActivate(ctx(PorHandler, 'admin', user('ADMIN')))).toBe(true);
  });

  it('@Roles na classe vale para o handler sem @Roles', () => {
    expect(guard.canActivate(ctx(PorClasse, 'herdada', user('STUDENT')))).toBe(true);
    expectForbidden(() => guard.canActivate(ctx(PorClasse, 'herdada', user('ADMIN'))));
  });

  it('@Roles no handler sobrescreve o da classe', () => {
    expect(guard.canActivate(ctx(PorClasse, 'sobrescrita', user('ADMIN')))).toBe(true);
    expectForbidden(() => guard.canActivate(ctx(PorClasse, 'sobrescrita', user('STUDENT'))));
  });
});
