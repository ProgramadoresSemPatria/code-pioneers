export const KEY_ID: string;
export const PUBLIC_KEY: string;
export const CODES: Record<'valid' | 'badSignature' | 'tampered' | 'revoked' | 'unknown' | 'codeMismatch' | 'keyMismatch' | 'evidenceTampered', string>;
export function verifyFixture(code: string): Record<string, unknown> | null;
export function canonical(value: unknown): string;
export function normalizeCode(input: string): string | null;
export const EVIDENCE: {
  repoUrl: string;
  commitSha: string;
  skills: string[];
  interviewExcerpts: { question: string; answer: string }[];
};
export function evidenceHashOf(evidence: unknown): string;
