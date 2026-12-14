import type { IntegrityLevel } from '@cp/shared/integrity';
import { certificatePayloadSchema, type CertificatePayload } from '@cp/shared/payload';
import type { TrailSlug } from '@cp/shared/public-code';
import type { CertLevel, ScoreBreakdown } from '@cp/shared/score';

export interface BuildCertificatePayloadInput {
  code: string;
  holder: string;
  trail: TrailSlug;
  level: CertLevel;
  breakdown: ScoreBreakdown;
  total: number;
  integrity: IntegrityLevel;
  issuedAt: Date;
  /** sha256 hex das evidências (`evidenceHash` do shared). */
  evidenceHash: string;
  keyId: string;
}

/**
 * Monta e valida o `CertificatePayload` canônico pronto para assinatura Ed25519 (ADR 0006).
 */
export function buildCertificatePayload(input: BuildCertificatePayloadInput): CertificatePayload {
  if (!(input.issuedAt instanceof Date) || !Number.isFinite(input.issuedAt.getTime())) {
    throw new RangeError('issuedAt deve ser uma data válida');
  }

  return certificatePayloadSchema.parse({
    code: input.code,
    holder: input.holder,
    trail: input.trail,
    level: input.level,
    score: {
      total: input.total,
      exam: input.breakdown.exam,
      practical: input.breakdown.practical,
      interview: input.breakdown.interview,
      tracking: input.breakdown.tracking,
    },
    integrity: input.integrity,
    issuedAt: input.issuedAt.toISOString(),
    evidenceHash: input.evidenceHash,
    keyId: input.keyId,
  });
}
