import { z } from 'zod';
import { safeRelativePath } from '../safe-schemas.ts';
import { practicalRubricSchema } from '../score.ts';

export const practicalReviewSchema = z.strictObject({
  rubric: practicalRubricSchema,
  comments: z.array(z.string().min(1).max(600)).max(10),
  skills: z.array(z.string().min(1).max(60)).min(1).max(8),
  decisionPoints: z
    .array(
      z.strictObject({
        file: safeRelativePath,
        topic: z.string().min(1).max(200),
        question: z.string().min(1).max(600),
      }),
    )
    .min(3)
    .max(5),
});
export type PracticalReview = z.infer<typeof practicalReviewSchema>;
