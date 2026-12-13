import { certificatePayloadSchema } from '@cp/shared/payload';
import { describe, expect, it } from 'vitest';
import { buildCertificatePayload } from './build-payload';

describe('buildCertificatePayload', () => {
  it('monta CertificatePayload válido em certificatePayloadSchema com issuedAt em ISO UTC', () => {
    const issuedAt = new Date('2026-12-11T15:30:45.123Z');
    const payload = buildCertificatePayload({
      code: 'TLFS26-4K9M-2P7Q-8R3T',
      holder: 'Ana Silva',
      trail: 'full-stack-engineer',
      level: 'distinction',
      breakdown: { exam: 18, practical: 26, interview: 31, tracking: 13.5 },
      total: 88.5,
      integrity: 'high',
      issuedAt,
      evidenceHash: 'a'.repeat(64),
      keyId: 'key-2026-01',
    });

    expect(certificatePayloadSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      code: 'TLFS26-4K9M-2P7Q-8R3T',
      holder: 'Ana Silva',
      trail: 'full-stack-engineer',
      level: 'distinction',
      score: {
        total: 88.5,
        exam: 18,
        practical: 26,
        interview: 31,
        tracking: 13.5,
      },
      integrity: 'high',
      issuedAt: '2026-12-11T15:30:45.123Z',
      evidenceHash: 'a'.repeat(64),
      keyId: 'key-2026-01',
    });
  });

  it('rejeita evidenceHash fora do formato sha256 hex', () => {
    expect(() =>
      buildCertificatePayload({
        code: 'TLFS26-4K9M-2P7Q-8R3T',
        holder: 'Ana Silva',
        trail: 'full-stack-engineer',
        level: 'approved',
        breakdown: { exam: 14, practical: 20, interview: 25, tracking: 12 },
        total: 71,
        integrity: 'medium',
        issuedAt: new Date('2026-12-11T15:30:45.123Z'),
        evidenceHash: 'curto',
        keyId: 'key-2026-01',
      }),
    ).toThrow();
  });

  it('rejeita data inválida ou campos fora do contrato', () => {
    expect(() =>
      buildCertificatePayload({
        code: 'TLFS26-4K9M-2P7Q-8R3T',
        holder: 'Ana Silva',
        trail: 'full-stack-engineer',
        level: 'approved',
        breakdown: { exam: 14, practical: 20, interview: 25, tracking: 12 },
        total: 71,
        integrity: 'medium',
        issuedAt: new Date('invalid'),
        evidenceHash: 'a'.repeat(64),
        keyId: 'key-2026-01',
      }),
    ).toThrow();
  });
});
