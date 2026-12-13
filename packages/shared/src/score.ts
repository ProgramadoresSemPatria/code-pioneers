import { z } from 'zod';

export const stageSchema = z.enum(['exam', 'practical', 'interview', 'tracking']);
export type Stage = z.infer<typeof stageSchema>;

// Política de nota (ADR 0002). Mudar qualquer valor exige uma ADR nova.
export const STAGE_MAX = Object.freeze({
  exam: 20,
  practical: 30,
  interview: 35,
  tracking: 15,
} as const satisfies Record<Stage, number>);
export const STAGE_MIN = Object.freeze({
  exam: 10,
  practical: 15,
  interview: 17.5,
  tracking: 7.5,
} as const satisfies Record<Stage, number>);

export const MAX_TOTAL = 100;
export const PASS_SCORE = 70;
export const DISTINCTION_SCORE = 85;

export const scoreBreakdownSchema = z.strictObject({
  exam: z.number().min(0).max(STAGE_MAX.exam),
  practical: z.number().min(0).max(STAGE_MAX.practical),
  interview: z.number().min(0).max(STAGE_MAX.interview),
  tracking: z.number().min(0).max(STAGE_MAX.tracking),
});
export type ScoreBreakdown = z.infer<typeof scoreBreakdownSchema>;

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

const PRACTICAL_MAX_RAW = 25; // 5 critérios × 5
const TURN_MAX_RAW = 15; // 3 critérios × 5

// Entrada inválida lança RangeError: nunca vira nota, nem passa pelos mínimos (ADR 0013).
// Valor não finito (NaN, ±Infinity) é recusado qualquer que seja o limite.
function assertRange(name: string, v: number, min: number, max: number): void {
  if (!Number.isFinite(v) || v < min || v > max)
    throw new RangeError(`${name} fora da faixa ${min}–${max}: ${v}`);
}

// Contagens (acertos, aulas, turnos) são inteiras.
function assertCount(name: string, v: number, min: number, max: number): void {
  assertRange(name, v, min, max);
  if (!Number.isInteger(v)) throw new RangeError(`${name} deve ser inteiro: ${v}`);
}

// Usa o schema como fonte dos limites e não deixa o ZodError vazar.
function parseRubric<T>(name: string, schema: z.ZodType<T>, v: unknown): T {
  const r = schema.safeParse(v);
  if (r.success) return r.data;
  const { path, message } = r.error.issues[0]!;
  throw new RangeError(`${name} inválida (${path.join('.') || 'raiz'}): ${message}`);
}

export const round1 = (n: number): number => Math.round((n + Number.EPSILON) * 10) / 10;

export function computeFinalScore(b: ScoreBreakdown): {
  total: number;
  level: CertLevel | null;
  failedStages: Stage[];
} {
  for (const s of stageSchema.options) assertRange(s, b[s], 0, STAGE_MAX[s]);
  const total = round1(stageSchema.options.reduce((sum, s) => sum + b[s], 0));
  const failedStages = stageSchema.options.filter((s) => b[s] < STAGE_MIN[s]);
  const level =
    failedStages.length > 0 ? null : total >= DISTINCTION_SCORE ? 'distinction' : total >= PASS_SCORE ? 'approved' : null;
  return { total, level, failedStages };
}

export function scoreExam(correct: number, total: number): number {
  assertCount('total de questões', total, 0, Infinity);
  assertCount('acertos', correct, 0, total);
  return total === 0 ? 0 : round1((correct / total) * STAGE_MAX.exam);
}

export function scorePractical(rubric: PracticalRubric): number {
  const r = parseRubric('rubrica do desafio', practicalRubricSchema, rubric);
  return round1(
    ((r.architecture + r.security + r.codeQuality + r.tests + r.readme) / PRACTICAL_MAX_RAW) *
      STAGE_MAX.practical,
  );
}

export function scoreInterview(turns: InterviewTurnRubric[], expectedTurns = 5): number {
  assertCount('turnos esperados', expectedTurns, 1, Infinity);
  assertCount('turnos recebidos', turns.length, 0, expectedTurns);
  const rubrics = turns.map((t, i) =>
    parseRubric(`rubrica do turno ${i + 1}`, interviewTurnRubricSchema, t),
  );
  if (rubrics.length === 0) return 0;
  const sum = rubrics.reduce((a, t) => a + t.mastery + t.codeConsistency + t.depth, 0);
  return round1((sum / (expectedTurns * TURN_MAX_RAW)) * STAGE_MAX.interview);
}

export function computeTrackingScore(i: {
  completedLessons: number;
  totalLessons: number;
  avgAiLevel: number;
}): number {
  assertCount('total de aulas', i.totalLessons, 0, Infinity);
  assertCount('aulas concluídas', i.completedLessons, 0, i.totalLessons);
  assertRange('média de IA', i.avgAiLevel, 0, 5);
  const half = STAGE_MAX.tracking / 2;
  const lessons = i.totalLessons === 0 ? 0 : (half * i.completedLessons) / i.totalLessons;
  return round1(lessons + (half * i.avgAiLevel) / 5);
}
