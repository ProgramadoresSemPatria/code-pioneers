import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { normalizePublicCode, trailSlugSchema } from '@cp/shared/public-code';
import { scoreBreakdownSchema } from '@cp/shared/score';
import { resolvePublicWebUrl } from '../common/configure-app';
import { AppError } from '../common/errors';
import { PrismaClient } from '../prisma/prisma';
import { buildCertificatePayload } from './build-payload';
import { renderCertificatePdf } from './certificate-pdf';

const codeParamSchema = z.string().min(1).max(64);
const integrityLevelSchema = z.enum(['high', 'medium', 'low']);

@Injectable()
export class CertificatePdfService {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async generate(rawCode: string): Promise<{ publicCode: string; bytes: Uint8Array }> {
    const parsedCode = codeParamSchema.safeParse(rawCode);
    const publicCode = parsedCode.success ? normalizePublicCode(parsedCode.data) : null;
    if (!publicCode) {
      throw new AppError(400, 'INVALID_CODE', 'Código de certificado inválido.');
    }

    const cert = await this.prisma.certificate.findUnique({
      where: { publicCode },
      select: {
        publicCode: true,
        status: true,
        finalScore: true,
        level: true,
        scoreBreakdown: true,
        integrityLevel: true,
        keyId: true,
        issuedAt: true,
        enrollment: {
          select: {
            user: { select: { name: true } },
            trail: { select: { slug: true, name: true } },
          },
        },
      },
    });

    if (!cert) {
      throw new AppError(404, 'NOT_FOUND', 'Certificado não encontrado.');
    }

    const payload = buildCertificatePayload({
      code: cert.publicCode,
      holder: cert.enrollment.user.name,
      trail: trailSlugSchema.parse(cert.enrollment.trail.slug),
      level: cert.level === 'DISTINCTION' ? 'distinction' : 'approved',
      breakdown: scoreBreakdownSchema.parse(cert.scoreBreakdown),
      total: cert.finalScore,
      integrity: integrityLevelSchema.parse(cert.integrityLevel),
      issuedAt: cert.issuedAt,
      keyId: cert.keyId,
    });

    const baseUrl = resolvePublicWebUrl();
    const verifyUrl = `${baseUrl}/verify/${cert.publicCode}?m=qr`;
    const bytes = await renderCertificatePdf({
      payload,
      trailName: cert.enrollment.trail.name,
      verifyUrl,
      revoked: cert.status === 'REVOKED',
    });

    return { publicCode: cert.publicCode, bytes };
  }
}
