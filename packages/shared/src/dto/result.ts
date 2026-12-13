import { z } from 'zod';
import { trailSlugSchema } from '../public-code.ts';
import { webUrl } from '../safe-schemas.ts';
import { certLevelSchema, scoreBreakdownSchema, stageSchema } from '../score.ts';

export const finalizeSchema = z.strictObject({ shareEvidence: z.boolean() });
export type FinalizeInput = z.infer<typeof finalizeSchema>;

// Crockford base32 (sem I, L, O, U), exibido XXXX-XXXX-XXXX
const CODE_GROUP = '[0-9A-HJKMNP-TV-Z]{4}';

export const releaseViewSchema = z.strictObject({
  url: webUrl,
  code: z.string().regex(new RegExp(`^${CODE_GROUP}-${CODE_GROUP}-${CODE_GROUP}$`)),
  expiresAt: z.iso.datetime(),
});
export type ReleaseViewDto = z.infer<typeof releaseViewSchema>;

export const finalizeResultSchema = z.strictObject({
  result: z.enum(['passed', 'failed']),
  total: z.number().min(0),
  level: certLevelSchema.nullable(),
  breakdown: scoreBreakdownSchema,
  failedStages: z.array(stageSchema),
  release: releaseViewSchema.optional(),
});
export type FinalizeResult = z.infer<typeof finalizeResultSchema>;

// Leitura do resultado (GET /enrollments/me/result). Sem release, token nem código de liberação:
// esses só aparecem uma vez, na resposta do finalize.
export const resultViewSchema = z.strictObject({
  enrollmentId: z.string(),
  status: z.enum(['APPROVED', 'CERTIFIED', 'FAILED']),
  trail: z.strictObject({ slug: trailSlugSchema, name: z.string() }),
  result: z.enum(['passed', 'failed']),
  total: z.number().min(0),
  level: certLevelSchema.nullable(),
  breakdown: scoreBreakdownSchema,
  failedStages: z.array(stageSchema),
  // null só quando não existe certificado. Revogado volta com status REVOKED (o /verify já é público).
  certificate: z
    .strictObject({ code: z.string().min(1).max(64), status: z.enum(['VALID', 'REVOKED']) })
    .nullable(),
});
export type ResultView = z.infer<typeof resultViewSchema>;
