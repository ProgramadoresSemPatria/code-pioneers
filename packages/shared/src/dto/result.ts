import { z } from 'zod';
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
