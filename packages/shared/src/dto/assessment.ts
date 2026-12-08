import { z } from 'zod';
import { practicalReviewSchema } from '../ai-schemas/practical.ts';
import { ASSESSMENT_STATUSES } from '../transitions.ts';

export const assessmentTypeSchema = z.enum(['EXAM', 'PRACTICAL', 'INTERVIEW']);
export type AssessmentType = z.infer<typeof assessmentTypeSchema>;

// Nenhum campo de gabarito (`answer`) aqui, de propósito.
export const examStartResponseSchema = z.strictObject({
  assessmentId: z.string(),
  questions: z
    .array(
      z.strictObject({
        questionId: z.string(),
        statement: z.string(),
        options: z.array(z.string()).length(4),
      }),
    )
    .min(1)
    .max(10),
});
export type ExamStartResponse = z.infer<typeof examStartResponseSchema>;

export const examSubmitSchema = z.strictObject({
  answers: z
    .array(
      z.strictObject({
        questionId: z.string().min(1).max(64),
        optionIndex: z.number().int().min(0).max(3),
        timeSpentMs: z.number().int().min(0).max(86_400_000),
      }),
    )
    .min(1)
    .max(10)
    .refine((a) => new Set(a.map((x) => x.questionId)).size === a.length, {
      message: 'questionId repetido',
    }),
});
export type ExamSubmitInput = z.infer<typeof examSubmitSchema>;

export const examSubmitResultSchema = z.strictObject({
  score: z.number().min(0),
  correct: z.number().int().min(0),
  total: z.number().int().min(1),
});
export type ExamSubmitResult = z.infer<typeof examSubmitResultSchema>;

// Só https://github.com/{owner}/{repo}[.git][/], sem usuário, query, fragmento nem path extra.
const GITHUB_REPO_URL = /^https:\/\/github\.com\/[A-Za-z0-9-]{1,39}\/[A-Za-z0-9._-]{1,100}(?:\.git)?\/?$/;

export const practicalSubmitSchema = z.strictObject({
  repoUrl: z
    .string()
    .max(300)
    .regex(GITHUB_REPO_URL, { message: 'use https://github.com/{owner}/{repo}' })
    .refine((u) => !/\/\.{1,2}(?:\.git)?\/?$/.test(u), { message: 'repositório inválido' }),
});
export type PracticalSubmitInput = z.infer<typeof practicalSubmitSchema>;

export const assessmentAcceptedSchema = z.strictObject({ assessmentId: z.string() });

export const interviewTurnSchema = z.strictObject({ text: z.string().min(1).max(4000) });
export type InterviewTurnInput = z.infer<typeof interviewTurnSchema>;

// O aluno vê a avaliação sem os pontos de decisão (perguntas da entrevista).
const reviewViewSchema = practicalReviewSchema.pick({ rubric: true, comments: true, skills: true });

export const assessmentViewSchema = z.strictObject({
  id: z.string(),
  type: assessmentTypeSchema,
  status: z.enum(ASSESSMENT_STATUSES),
  score: z.number().nullable(),
  maxScore: z.number(),
  review: reviewViewSchema.optional(),
  // sem rubricScores: a nota por turno não é exposta
  turns: z
    .array(
      z.strictObject({
        turnNo: z.number().int().min(1),
        speaker: z.enum(['AI', 'CANDIDATE']),
        text: z.string(),
      }),
    )
    .optional(),
});
export type AssessmentView = z.infer<typeof assessmentViewSchema>;
