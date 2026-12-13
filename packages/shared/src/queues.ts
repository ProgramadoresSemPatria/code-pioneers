// Contrato das filas (T10). Puro: sem BullMQ aqui, só nomes, dados e opções.
export const QUEUE = { ai: 'ai' } as const; // a fila é só da IA; a emissão roda no request (ADR 0010)

export type JobMap = {
  'comprehension.evaluate': { checkId: string };
  'practical.review': { assessmentId: string };
  'interview.advance': { assessmentId: string };
};
export type JobName = keyof JobMap;

export const JOB_OPTS = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 2000 },
  removeOnComplete: 1000,
  removeOnFail: { age: 7 * 24 * 3600 },
} as const;

export const INTERVIEW_TURNS = 5;
