import { z } from 'zod';
import { difficultySchema } from '../content.ts';

export const generatedQuestionsSchema = z.strictObject({
  questions: z
    .array(
      z.strictObject({
        statement: z.string().min(10).max(500),
        options: z.array(z.string().min(1).max(300)).length(4),
        answer: z.number().int().min(0).max(3),
        difficulty: difficultySchema,
        moduleTitle: z.string().min(1).max(120),
      }),
    )
    .min(1)
    .max(20),
});
export type GeneratedQuestions = z.infer<typeof generatedQuestionsSchema>;
