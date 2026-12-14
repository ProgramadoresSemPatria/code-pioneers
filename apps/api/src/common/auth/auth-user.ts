import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export type Role = 'STUDENT' | 'ADMIN';
export type AuthUser = { id: string; name: string; email: string; role: Role };
export type AuthedRequest = Request & { user?: AuthUser };

/** Usuário autenticado pelo `JwtGuard` (carregado do banco). */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const user = ctx.switchToHttp().getRequest<AuthedRequest>().user;
  if (!user) throw new Error('CurrentUser usado numa rota sem JwtGuard');
  return user;
});
