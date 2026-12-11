// Schema local até a P08b; mover para @cp/shared/dto/auth.
import { z } from 'zod';

// Alfabeto Crockford base32: 0-9 e A-Z sem I, L, O, U.
const CROCKFORD = /^[0-9A-HJKMNP-TV-Z]{12}$/;

/** 'abcd efgh jkmn' → 'ABCD-EFGH-JKMN'; qualquer coisa fora de 12 chars Crockford → null. */
export function normalizeRecoveryCode(raw: string): string | null {
  const compact = raw.replace(/[\s-]+/g, '').toUpperCase();
  if (!CROCKFORD.test(compact)) return null;
  return `${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8)}`;
}

// Mesma regra do emailSchema de @cp/shared/dto/auth (que não é exportado).
const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

const codeSchema = z.string().transform((raw, ctx) => {
  const code = normalizeRecoveryCode(raw);
  if (code === null) {
    ctx.addIssue({ code: 'custom', message: 'invalid_recovery_code' });
    return z.NEVER;
  }
  return code;
});

export const recoverSchema = z.object({
  email: emailSchema,
  recoveryCode: codeSchema,
  newPassword: z.string().min(8).max(128),
});
export type RecoverInput = z.infer<typeof recoverSchema>;
