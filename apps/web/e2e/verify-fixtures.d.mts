export const KEY_ID: string;
export const PUBLIC_KEY: string;
export const CODES: Record<'valid' | 'badSignature' | 'tampered' | 'revoked' | 'unknown' | 'codeMismatch' | 'keyMismatch', string>;
export function verifyFixture(code: string): Record<string, unknown> | null;
