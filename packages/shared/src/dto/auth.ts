import { z } from 'zod';
import { CROCKFORD } from '../public-code.ts';

export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const registerSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .normalize('NFC')
    .min(2)
    .max(80)
    .refine((n) => !/\p{C}/u.test(n), { message: 'caracteres de controle não são permitidos' }),
  email: emailSchema,
  password: z.string().min(8).max(128),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.strictObject({
  email: emailSchema,
  password: z.string().min(1).max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const userDtoSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string(),
  email: z.email(),
  role: z.enum(['STUDENT', 'ADMIN']),
});
export type UserDto = z.infer<typeof userDtoSchema>;

/** Formato de erro comum de toda a API. */
export const apiErrorSchema = z.strictObject({
  error: z.strictObject({
    code: z.string().min(1),
    message: z.string(),
    /** Só em alguns erros (ex.: `remainingAttempts` no INVALID_RELEASE_CODE). */
    details: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

const RECOVERY_CODE_LEN = 12;
const RECOVERY_MAX_INPUT_LEN = 64;

/** 'abcd efgh jkmn' → 'ABCD-EFGH-JKMN'. Mapeia O→0 e I/L→1 (Crockford); U, símbolos e tamanho errado → null. */
export function normalizeRecoveryCode(raw: string): string | null {
  if (typeof raw !== 'string' || raw.length > RECOVERY_MAX_INPUT_LEN) return null;
  // Só ASCII: toUpperCase() de Unicode viraria ASCII ('ſ'→'S', 'ı'→'I') e burlaria a allowlist.
  if (!/^[0-9A-Za-z \t\r\n-]*$/.test(raw)) return null;
  const compact = raw
    .replace(/[ \t\r\n-]+/g, '')
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (compact.length !== RECOVERY_CODE_LEN) return null;
  for (const ch of compact) if (!CROCKFORD.includes(ch)) return null;
  return `${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8)}`;
}

/** Código na forma canônica `XXXX-XXXX-XXXX` (já normalizado, como a API devolve). */
export const recoveryCodeSchema = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);

const recoveryCodeInputSchema = z.string().transform((raw, ctx) => {
  const code = normalizeRecoveryCode(raw);
  if (code === null) {
    ctx.addIssue({ code: 'custom', message: 'invalid_recovery_code' });
    return z.NEVER;
  }
  return code;
});

export const recoverSchema = z.strictObject({
  email: emailSchema,
  recoveryCode: recoveryCodeInputSchema,
  newPassword: z.string().min(8).max(128),
});
export type RecoverInput = z.infer<typeof recoverSchema>;

/** Resposta do cadastro: o usuário e o código de recuperação (mostrado uma única vez). */
export const registerResponseSchema = userDtoSchema.extend({ recoveryCode: recoveryCodeSchema });
export type RegisterResponse = z.infer<typeof registerResponseSchema>;

/** Resposta da recuperação e da geração de novo código: o código novo. */
export const recoverResponseSchema = z.strictObject({ recoveryCode: recoveryCodeSchema });
export type RecoverResponse = z.infer<typeof recoverResponseSchema>;

/** Aluno logado gera um novo código confirmando a senha. */
export const regenerateRecoveryCodeSchema = z.strictObject({ password: z.string().min(1).max(128) });
export type RegenerateRecoveryCodeInput = z.infer<typeof regenerateRecoveryCodeSchema>;

/** Admin gera um novo código para um aluno. */
export const adminRecoveryCodeSchema = z.strictObject({ email: emailSchema });
export type AdminRecoveryCodeInput = z.infer<typeof adminRecoveryCodeSchema>;
