import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { PrismaClient } from '../../prisma/prisma';
import { AppError } from '../errors';
import type { AuthedRequest } from './auth-user';
import { SESSION_COOKIE, SessionService } from './session.service';

const unauthorized = (): AppError => new AppError(401, 'UNAUTHORIZED', 'Autenticação necessária.');

/** Lê o cookie `cp_session`, confere o JWT e a `sessionVersion` no banco (uma consulta pela PK). */
@Injectable()
export class JwtGuard implements CanActivate {
  constructor(
    @Inject(SessionService) private readonly session: SessionService,
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const token = (req.cookies as Record<string, unknown> | undefined)?.[SESSION_COOKIE];
    if (typeof token !== 'string' || token === '') throw unauthorized();
    const payload = await this.session.verify(token);
    if (!payload) throw unauthorized();
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, name: true, email: true, role: true, sessionVersion: true },
    });
    if (!user || user.sessionVersion !== payload.sv) throw unauthorized();
    req.user = { id: user.id, name: user.name, email: user.email, role: user.role };
    return true;
  }
}
