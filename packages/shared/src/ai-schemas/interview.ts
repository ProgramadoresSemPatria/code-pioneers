import { z } from 'zod';
import { safeRelativePath } from '../safe-schemas.ts';
import { interviewTurnRubricSchema } from '../score.ts';

export const interviewQuestionSchema = z.strictObject({
  question: z.string().min(10).max(600),
  refersTo: safeRelativePath,
});
export type InterviewQuestion = z.infer<typeof interviewQuestionSchema>;

export const interviewScoreSchema = z.strictObject({
  rubric: interviewTurnRubricSchema,
  consistencyFlag: z.boolean(),
  note: z.string().max(600),
});
export type InterviewScore = z.infer<typeof interviewScoreSchema>;
