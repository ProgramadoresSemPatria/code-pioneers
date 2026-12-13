import { z } from 'zod';
import { trailSlugSchema } from './public-code.ts';
import { certLevelSchema } from './score.ts';

// Só o schema (T1B). A montagem e a assinatura entram na T5/T17 (A).
export const certificatePayloadSchema = z.strictObject({
  code: z.string().min(1).max(40),
  holder: z.string().min(1).max(80),
  trail: trailSlugSchema,
  level: certLevelSchema,
  score: z.strictObject({
    total: z.number().min(0),
    exam: z.number().min(0),
    practical: z.number().min(0),
    interview: z.number().min(0),
    tracking: z.number().min(0),
  }),
  integrity: z.enum(['high', 'medium', 'low']),
  issuedAt: z.iso.datetime(),
  evidenceHash: z.string().regex(/^[0-9a-f]{64}$/), // sha256 hex de canonicalize(evidence), ADR 0028
  keyId: z.string().min(1).max(64),
});
export type CertificatePayload = z.infer<typeof certificatePayloadSchema>;
