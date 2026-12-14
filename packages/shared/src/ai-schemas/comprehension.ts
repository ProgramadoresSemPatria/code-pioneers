import { z } from 'zod';

export const comprehensionResultSchema = z.strictObject({
  level: z.number().int().min(1).max(5),
  feedback: z.string().min(1).max(1200),
});
export type ComprehensionResult = z.infer<typeof comprehensionResultSchema>;
