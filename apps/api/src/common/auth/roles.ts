import { type CanActivate, type ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppError } from '../errors';
import type { AuthedRequest, Role } from './auth-user';

const ROLES_KEY = 'cp:roles';

export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Usar depois do `JwtGuard`. Nega por padrão: sem papel declarado ou sem usuário → 403. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    if (!roles || roles.length === 0 || !user || !roles.includes(user.role)) {
      throw new AppError(403, 'FORBIDDEN', 'Acesso negado.');
    }
    return true;
  }
}
