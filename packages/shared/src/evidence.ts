import { z } from 'zod';
import { canonicalize } from './canonical-json.ts';

// Evidências públicas do certificado (/verify). `evidenceHash` no payload assinado cobre este objeto (ADR 0028).
export const evidenceSchema = z.strictObject({
  repoUrl: z.string(),
  commitSha: z.string(),
  skills: z.array(z.string()),
  interviewExcerpts: z.array(z.strictObject({ question: z.string(), answer: z.string() })).max(2),
});
export type Evidence = z.infer<typeof evidenceSchema>;

/**
 * sha256 hex de `canonicalize(evidence)`. Assíncrona: usa WebCrypto (`globalThis.crypto.subtle`),
 * que existe no navegador e no Node 20+, sem `node:*` (ADR 0028).
 */
export async function evidenceHash(evidence: Evidence): Promise<string> {
  const data = new TextEncoder().encode(canonicalize(evidence));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}
