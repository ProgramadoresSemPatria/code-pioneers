import { z } from 'zod';
import { canonicalize } from './canonical-json.ts';
import { sha256Hex } from './sha256.ts';

// Evidências públicas do certificado (/verify). `evidenceHash` no payload assinado cobre este objeto (ADR 0028).
export const evidenceSchema = z.strictObject({
  repoUrl: z.string(),
  commitSha: z.string(),
  skills: z.array(z.string()),
  interviewExcerpts: z.array(z.strictObject({ question: z.string(), answer: z.string() })).max(2),
});
export type Evidence = z.infer<typeof evidenceSchema>;

/** sha256 hex de `canonicalize(evidence)`. Pura e síncrona: igual no servidor e no navegador. */
export function evidenceHash(evidence: Evidence): string {
  return sha256Hex(canonicalize(evidence));
}
