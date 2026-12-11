import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { CookieOptions, Response } from 'express';
import { z } from 'zod';
import type { Role } from './auth-user';

export const SESSION_COOKIE = 'cp_session';
const SESSION_DAYS = 7;
export const MIN_JWT_SECRET_LENGTH = 32;

const payloadSchema = z.object({
  sub: z.string().min(1),
  role: z.enum(['STUDENT', 'ADMIN']),
  sv: z.number().int().nonnegative(),
});
export type SessionPayload = z.infer<typeof payloadSchema>;

/** JWT_SECRET obrigatório com pelo menos 32 caracteres; sem isso a API não sobe. */
export function requireJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.JWT_SECRET;
  if (!secret || secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(`JWT_SECRET ausente ou curta demais: defina um valor aleatório com pelo menos ${MIN_JWT_SECRET_LENGTH} caracteres.`);
  }
  return secret;
}

export function cookieOptions(env: NodeJS.ProcessEnv = process.env): CookieOptions {
  return { httpOnly: true, sameSite: 'lax', secure: env.COOKIE_SECURE === 'true', path: '/' };
}

@Injectable()
export class SessionService {
  constructor(@Inject(JwtService) private readonly jwt: JwtService) {}

  /** Assina o JWT (HS256, 7 dias) e grava o cookie `cp_session`. */
  async issue(res: Response, user: { id: string; role: Role; sessionVersion: number }): Promise<void> {
    const token = await this.jwt.signAsync(
      { sub: user.id, role: user.role, sv: user.sessionVersion } satisfies SessionPayload,
      { algorithm: 'HS256', expiresIn: `${SESSION_DAYS}d` },
    );
    res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000 });
  }

  clear(res: Response): void {
    res.clearCookie(SESSION_COOKIE, cookieOptions());
  }

  /** Verifica assinatura (só HS256), validade e formato. Qualquer falha → null. */
  async verify(token: string): Promise<SessionPayload | null> {
    try {
      const raw: unknown = await this.jwt.verifyAsync(token, { algorithms: ['HS256'] });
      const parsed = payloadSchema.safeParse(raw);
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }
}
