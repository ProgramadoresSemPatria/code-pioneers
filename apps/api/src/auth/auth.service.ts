import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { LoginInput, RecoverInput, RegisterInput, UserDto } from '@cp/shared/dto/auth';
import { AppError } from '../common/errors';
import { PrismaClient } from '../prisma/prisma';
import { getDummyHash, hashPassword, safeVerify } from './passwords';
import { LOGIN_FREE_FAILURES, LOGIN_MAX_DELAY_MINUTES, LOGIN_MAX_EXPONENT } from './login-backoff';
import { createRecoveryCode } from './recovery-code';

export const MAX_RECOVERY_ATTEMPTS = 5;
export const RECOVERY_LOCK_MINUTES = 15;

type SessionUser = UserDto & { sessionVersion: number };

const invalidCredentials = (): AppError =>
  new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
const invalidRecovery = (): AppError =>
  new AppError(422, 'INVALID_RECOVERY', 'Não foi possível recuperar a senha com os dados informados.');

export function toUserDto(u: UserDto): UserDto {
  return { id: u.id, name: u.name, email: u.email, role: u.role };
}

@Injectable()
export class AuthService {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async register(input: RegisterInput): Promise<{ user: SessionUser; recoveryCode: string }> {
    const [passwordHash, recovery] = await Promise.all([hashPassword(input.password), createRecoveryCode()]);
    try {
      const user = await this.prisma.user.create({
        data: { name: input.name, email: input.email, passwordHash, recoveryCodeHash: recovery.hash },
        select: { id: true, name: true, email: true, role: true, sessionVersion: true },
      });
      return { user, recoveryCode: recovery.code };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new AppError(409, 'EMAIL_TAKEN', 'Este e-mail já está cadastrado.');
      }
      throw e;
    }
  }

  /**
   * Login com atraso progressivo por conta (ADR 0021). Conta inexistente, senha errada e conta em atraso
   * fazem o mesmo argon2 e devolvem a mesma resposta. A falha é contada por um UPDATE atômico (uma instrução),
   * então falhas paralelas não se perdem. Durante o atraso a senha nem é considerada e a tentativa não conta.
   */
  async login(input: LoginInput): Promise<SessionUser> {
    const rows = await this.prisma.$queryRaw<
      (SessionUser & { passwordHash: string; locked: boolean; loginFailures: number })[]
    >`SELECT "id", "name", "email", "role", "sessionVersion", "passwordHash", "loginFailures",
             COALESCE("loginLockedUntil" > now(), false) AS "locked"
      FROM "User" WHERE "email" = ${input.email}`;
    const user = rows[0];
    // Sem usuário, verifica contra um hash fixo: o tempo de resposta é o mesmo.
    const ok = await safeVerify(user?.passwordHash ?? (await getDummyHash()), input.password);
    if (!user) throw invalidCredentials();
    if (user.locked) throw invalidCredentials();
    if (!ok) {
      await this.prisma.$executeRaw`
        UPDATE "User"
        SET "loginFailures" = "loginFailures" + 1,
            "loginLockedUntil" = CASE WHEN "loginFailures" + 1 >= ${LOGIN_FREE_FAILURES}
              THEN now() + make_interval(mins => LEAST(power(2, LEAST("loginFailures" + 1 - ${LOGIN_FREE_FAILURES}, ${LOGIN_MAX_EXPONENT}))::int, ${LOGIN_MAX_DELAY_MINUTES}))
              ELSE "loginLockedUntil" END
        WHERE "id" = ${user.id}`;
      throw invalidCredentials();
    }
    if (user.loginFailures > 0) {
      await this.prisma.user.update({ where: { id: user.id }, data: { loginFailures: 0, loginLockedUntil: null } });
    }
    return { id: user.id, name: user.name, email: user.email, role: user.role, sessionVersion: user.sessionVersion };
  }

  /**
   * Recuperação por código. A tentativa é reservada ANTES da verificação (contador atômico no banco),
   * então rajadas paralelas não passam de 5 palpites por janela. Sucesso é compare-and-swap no hash do
   * código: um código vale para um único uso, mesmo com requisições concorrentes.
   */
  async recover(input: RecoverInput): Promise<{ recoveryCode: string }> {
    const rows = await this.prisma.$queryRaw<{ id: string; recoveryCodeHash: string }[]>`
      UPDATE "User"
      SET "recoveryAttempts" = CASE WHEN "recoveryAttempts" + 1 >= ${MAX_RECOVERY_ATTEMPTS} THEN 0 ELSE "recoveryAttempts" + 1 END,
          "recoveryLockedUntil" = CASE WHEN "recoveryAttempts" + 1 >= ${MAX_RECOVERY_ATTEMPTS} THEN now() + make_interval(mins => ${RECOVERY_LOCK_MINUTES}) ELSE "recoveryLockedUntil" END
      WHERE "email" = ${input.email}
        AND "recoveryCodeHash" IS NOT NULL
        AND ("recoveryLockedUntil" IS NULL OR "recoveryLockedUntil" <= now())
      RETURNING "id", "recoveryCodeHash"`;
    const row = rows[0];
    // Sem linha (e-mail inexistente, sem código ou bloqueado): mesmo custo de argon2 e mesma resposta.
    const ok = await safeVerify(row?.recoveryCodeHash ?? (await getDummyHash()), input.recoveryCode);
    if (!row || !ok) throw invalidRecovery();

    const [passwordHash, recovery] = await Promise.all([hashPassword(input.newPassword), createRecoveryCode()]);
    const swapped = await this.prisma.user.updateMany({
      where: { id: row.id, recoveryCodeHash: row.recoveryCodeHash },
      data: {
        passwordHash,
        recoveryCodeHash: recovery.hash,
        recoveryAttempts: 0,
        recoveryLockedUntil: null,
        sessionVersion: { increment: 1 },
      },
    });
    if (swapped.count !== 1) throw invalidRecovery();
    return { recoveryCode: recovery.code };
  }

  /** Aluno logado gera um novo código confirmando a senha. O antigo para de valer. */
  async regenerateRecoveryCode(userId: string, password: string): Promise<{ recoveryCode: string }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    const ok = await safeVerify(user?.passwordHash ?? (await getDummyHash()), password);
    if (!user || !ok) throw invalidCredentials();
    const recovery = await createRecoveryCode();
    await this.prisma.user.update({
      where: { id: userId },
      data: { recoveryCodeHash: recovery.hash, recoveryAttempts: 0, recoveryLockedUntil: null },
    });
    return { recoveryCode: recovery.code };
  }
}
