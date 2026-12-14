import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { normalizePublicCode } from '@cp/shared/public-code';
import { assertTransition } from '@cp/shared/transitions';
import { AppError } from '../common/errors';
import { createRecoveryCode } from '../auth/recovery-code';
import { PrismaClient } from '../prisma/prisma';

const codeParamSchema = z.string().min(1).max(64);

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

  /** Revoga um certificado `VALID` e a matrícula associada, exigindo motivo e registrando auditoria. */
  async revokeCertificate(
    adminId: string,
    rawCode: string,
    reason: string,
  ): Promise<{ code: string; status: 'REVOKED' }> {
    const parsedCode = codeParamSchema.safeParse(rawCode);
    const publicCode = parsedCode.success ? normalizePublicCode(parsedCode.data) : null;
    if (!publicCode) {
      throw new AppError(400, 'INVALID_CODE', 'Código de certificado inválido.');
    }

    const revokedCode = await this.prisma.$transaction(async (tx) => {
      const cert = await tx.certificate.findUnique({
        where: { publicCode },
        select: {
          id: true,
          publicCode: true,
          status: true,
          enrollmentId: true,
          enrollment: { select: { status: true } },
        },
      });
      if (!cert) {
        throw new AppError(404, 'NOT_FOUND', 'Certificado não encontrado.');
      }
      if (cert.status === 'REVOKED') {
        throw new AppError(409, 'ALREADY_REVOKED', 'Certificado já foi revogado.');
      }

      assertTransition('enrollment', cert.enrollment.status, 'REVOKED');

      const updated = await tx.certificate.updateMany({
        where: { id: cert.id, status: 'VALID' },
        data: { status: 'REVOKED', revokedReason: reason },
      });
      if (updated.count === 0) {
        throw new AppError(409, 'ALREADY_REVOKED', 'Certificado já foi revogado.');
      }

      await tx.enrollment.update({
        where: { id: cert.enrollmentId },
        data: { status: 'REVOKED' },
      });

      return cert.publicCode;
    });

    this.logger.log(
      JSON.stringify({
        event: 'admin.certificate_revoked',
        adminId,
        publicCode: revokedCode,
        at: new Date().toISOString(),
      }),
    );

    return { code: revokedCode, status: 'REVOKED' };
  }
}
