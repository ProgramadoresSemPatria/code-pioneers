import { z } from 'zod';
import { evidenceSchema } from '../evidence.ts';
import { certificatePayloadSchema } from '../payload.ts';

export const releaseRedeemSchema = z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'token inválido'), // 32 bytes em base64url
  code: z.string().min(12).max(32), // digitado à mão; a API normaliza
});
export type ReleaseRedeemInput = z.infer<typeof releaseRedeemSchema>;

export const releaseRedeemResultSchema = z.strictObject({ code: z.string() });

// Resposta pública: nunca e-mail nem IDs internos.
export const verifyResponseSchema = z.strictObject({
  status: z.enum(['VALID', 'REVOKED']),
  revokedReason: z.string().nullable(),
  payload: certificatePayloadSchema,
  signature: z.string(),
  keyId: z.string(),
  signatureValid: z.boolean(),
  evidence: evidenceSchema,
  verificationsCount: z.number().int().min(0),
});
export type VerifyResponse = z.infer<typeof verifyResponseSchema>;

export const certKeysSchema = z.strictObject({
  keys: z.array(
    z.strictObject({
      keyId: z.string(),
      alg: z.literal('Ed25519'),
      publicKey: z.string(),
      active: z.boolean(),
      retiredAt: z.iso.datetime().nullable(), // aposentada em; null enquanto não aposentada (ADR 0028)
    }),
  ),
});
export type CertKeys = z.infer<typeof certKeysSchema>;

export const revokeSchema = z.strictObject({ reason: z.string().min(5).max(300) });
export type RevokeInput = z.infer<typeof revokeSchema>;
