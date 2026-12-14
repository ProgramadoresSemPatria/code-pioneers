import { describe, expect, it } from 'vitest';
import {
  certKeysSchema,
  releaseRedeemSchema,
  revokeSchema,
  verifyResponseSchema,
} from '../../src/dto/verify.ts';

const verify = {
  status: 'VALID',
  revokedReason: null,
  payload: {
    code: 'TLFS26-ABCD-EFGH-JKMN',
    holder: 'Ana',
    trail: 'full-stack-engineer',
    level: 'approved',
    score: { total: 80, exam: 16, practical: 24, interview: 28, tracking: 12 },
    integrity: 'high',
    issuedAt: '2026-12-07T21:00:00.000Z',
    evidenceHash: 'a'.repeat(64),
    keyId: 'key-2026-12',
  },
  signature: 'c2ln',
  keyId: 'key-2026-12',
  signatureValid: true,
  evidence: {
    repoUrl: 'https://github.com/a/b',
    commitSha: 'abc123',
    skills: ['node'],
    interviewExcerpts: [{ question: 'q?', answer: 'a' }],
  },
  verificationsCount: 3,
};

describe('dto/verify', () => {
  it('releaseRedeemSchema', () => {
    const token = 'a'.repeat(43);
    expect(releaseRedeemSchema.safeParse({ token, code: 'ABCD-EFGH-JKMN' }).success).toBe(true);
    expect(releaseRedeemSchema.safeParse({ token: 'curto', code: 'ABCD-EFGH-JKMN' }).success).toBe(
      false,
    );
    expect(releaseRedeemSchema.safeParse({ token, code: '' }).success).toBe(false);
    expect(releaseRedeemSchema.safeParse({ token, code: 'x'.repeat(33) }).success).toBe(false);
  });

  it('verifyResponseSchema: válido, sem e-mail e sem IDs internos', () => {
    const parsed = verifyResponseSchema.parse(verify);
    expect(JSON.stringify(parsed)).not.toMatch(/@|enrollmentId|"id"/);
    expect(verifyResponseSchema.safeParse({ ...verify, email: 'a@b.c' }).success).toBe(false);
    expect(verifyResponseSchema.safeParse({ ...verify, id: 'x' }).success).toBe(false);
    expect(verifyResponseSchema.safeParse({ ...verify, status: 'X' }).success).toBe(false);
  });

  it('certKeysSchema', () => {
    const k = { keyId: 'k', alg: 'Ed25519', publicKey: 'abc', active: true, retiredAt: null };
    expect(certKeysSchema.safeParse({ keys: [k] }).success).toBe(true);
    const retired = { ...k, active: false, retiredAt: '2026-12-13T10:00:00.000Z' };
    expect(certKeysSchema.safeParse({ keys: [retired] }).success).toBe(true);
    expect(certKeysSchema.safeParse({ keys: [{ ...k, retiredAt: 'ontem' }] }).success).toBe(false);
    const semRetired: Record<string, unknown> = { ...k };
    delete semRetired.retiredAt;
    expect(certKeysSchema.safeParse({ keys: [semRetired] }).success).toBe(false);
    expect(certKeysSchema.safeParse({ keys: [{ ...k, alg: 'RSA' }] }).success).toBe(false);
  });

  it('revokeSchema: 5..300', () => {
    expect(revokeSchema.safeParse({ reason: 'fraude' }).success).toBe(true);
    expect(revokeSchema.safeParse({ reason: 'abcd' }).success).toBe(false);
    expect(revokeSchema.safeParse({ reason: 'x'.repeat(301) }).success).toBe(false);
  });
});
