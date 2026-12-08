import { z } from 'zod';

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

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
  error: z.strictObject({ code: z.string().min(1), message: z.string() }),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
