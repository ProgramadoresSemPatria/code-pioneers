import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppError } from '../common/errors';
import { createRecoveryCode } from '../auth/recovery-code';
import { PrismaClient } from '../prisma/prisma';

@Injectable()
export class AdminService {
  private readonly logger = new Logger('AdminAudit');

  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  /** Gera um novo código de recuperação para um ALUNO. O admin não define nem conhece a senha. */
  async regenerateRecoveryCode(adminId: string, email: string): Promise<{ recoveryCode: string }> {
    const target = await this.prisma.user.findUnique({ where: { email }, select: { id: true, role: true } });
    if (!target || target.role !== 'STUDENT') {
      throw new AppError(404, 'NOT_FOUND', 'Usuário não encontrado.');
    }
    const recovery = await createRecoveryCode();
    await this.prisma.user.update({
      where: { id: target.id },
      data: { recoveryCodeHash: recovery.hash, recoveryAttempts: 0, recoveryLockedUntil: null },
    });
    // Auditoria: quem e para quem. Nunca o código.
    this.logger.log(
      JSON.stringify({ event: 'admin.recovery_code_regenerated', adminId, userId: target.id, at: new Date().toISOString() }),
    );
    return { recoveryCode: recovery.code };
  }
}
