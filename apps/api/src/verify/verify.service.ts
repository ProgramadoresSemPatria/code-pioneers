import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { verifyResponseSchema, type VerifyResponse } from '@cp/shared/dto/verify';
import { normalizePublicCode, trailSlugSchema } from '@cp/shared/public-code';
import { scoreBreakdownSchema } from '@cp/shared/score';
import type { VerificationMethod } from '@prisma/client';
import { buildCertificatePayload } from '../certificates/build-payload';
import { buildEvidence, buildEvidenceHash, EVIDENCE_ASSESSMENTS_SELECT } from '../certificates/evidence';
import { verifyPayload } from '../certificates/signing';
import { issuedWithinKeyLifetime } from '../certificates/signing-key';
import { AppError } from '../common/errors';
import { PrismaClient } from '../prisma/prisma';

const MAX_USER_AGENT_LEN = 512;
const integrityLevelSchema = z.enum(['high', 'medium', 'low']);

export const verifyCodeParamSchema = z.string().min(1).max(64);
export const verifyMethodQuerySchema = z.enum(['qr', 'link', 'code']).optional();
export type VerifyMethodQuery = z.infer<typeof verifyMethodQuerySchema>;

const METHOD_MAP: Record<NonNullable<VerifyMethodQuery>, VerificationMethod> = {
  qr: 'QR',
  link: 'LINK',
  code: 'CODE',
};

function hashIp(ip: string): string {
  const salt = process.env.IP_HASH_SALT ?? '';
  return createHash('sha256').update(`${ip}${salt}`, 'utf8').digest('hex');
}

@Injectable()
export class VerifyService {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async verify(
    rawCode: string,
    queryMethod: VerifyMethodQuery,
    meta: { ip: string; userAgent: string },
  ): Promise<VerifyResponse> {
    const codeCheck = verifyCodeParamSchema.safeParse(rawCode);
    const publicCode = codeCheck.success ? normalizePublicCode(codeCheck.data) : null;
    if (!publicCode) {
      throw new AppError(400, 'INVALID_CODE', 'Código de certificado inválido.');
    }

    const cert = await this.prisma.certificate.findUnique({
      where: { publicCode },
      select: {
        id: true,
        publicCode: true,
        status: true,
        revokedReason: true,
        finalScore: true,
        level: true,
        scoreBreakdown: true,
        integrityLevel: true,
        signature: true,
        keyId: true,
        issuedAt: true,
        signingKey: { select: { publicKey: true, retiredAt: true } },
        enrollment: {
          select: {
            shareEvidence: true,
            user: { select: { name: true } },
            trail: { select: { slug: true } },
            assessments: EVIDENCE_ASSESSMENTS_SELECT,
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
      evidenceHash: await buildEvidenceHash(cert.enrollment),
      keyId: cert.keyId,
    });
    // ADR 0028: a página decide o selo por `signatureValid`; certificado emitido depois da aposentadoria da chave não vale.
    const signatureValid =
      verifyPayload(payload, cert.signature, cert.signingKey.publicKey) &&
      issuedWithinKeyLifetime(cert.issuedAt, cert.signingKey.retiredAt);

    const method: VerificationMethod = queryMethod ? METHOD_MAP[queryMethod] : 'CODE';
    await this.prisma.verificationLog.create({
      data: {
        certificateId: cert.id,
        method,
        ipHash: hashIp(meta.ip),
        userAgent: meta.userAgent.slice(0, MAX_USER_AGENT_LEN),
      },
    });
    const verificationsCount = await this.prisma.verificationLog.count({
      where: { certificateId: cert.id },
    });

    return verifyResponseSchema.parse({
      status: cert.status,
      revokedReason: cert.revokedReason,
      payload,
      signature: cert.signature,
      keyId: cert.keyId,
      signatureValid,
      evidence: buildEvidence(cert.enrollment),
      verificationsCount,
    });
  }
}
