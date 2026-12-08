import { z } from 'zod';

// Só os tipos e schemas (T1B). Escalas, mínimos e cálculo entram na T3 (C), sem mudar estes nomes.
export const stageSchema = z.enum(['exam', 'practical', 'interview', 'tracking']);
export type Stage = z.infer<typeof stageSchema>;

export const scoreBreakdownSchema = z.strictObject({
  exam: z.number().min(0),
  practical: z.number().min(0),
  interview: z.number().min(0),
  tracking: z.number().min(0),
});
export type ScoreBreakdown = Record<Stage, number>;

export const certLevelSchema = z.enum(['approved', 'distinction']);
export type CertLevel = z.infer<typeof certLevelSchema>;

const rubricScore = z.number().int().min(0).max(5);

export const practicalRubricSchema = z.strictObject({
  architecture: rubricScore,
  security: rubricScore,
  codeQuality: rubricScore,
  tests: rubricScore,
  readme: rubricScore,
});
export type PracticalRubric = z.infer<typeof practicalRubricSchema>;

export const interviewTurnRubricSchema = z.strictObject({
  mastery: rubricScore,
  codeConsistency: rubricScore,
  depth: rubricScore,
});
export type InterviewTurnRubric = z.infer<typeof interviewTurnRubricSchema>;
