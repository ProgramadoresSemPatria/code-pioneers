// As únicas mudanças de status permitidas (ADR 0001, invariante 5; CONTEXT §6).
export const ENROLLMENT_STATUSES = [
  'IN_PROGRESS',
  'ASSESSING',
  'APPROVED',
  'CERTIFIED',
  'FAILED',
  'REVOKED',
] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];

export const ASSESSMENT_STATUSES = [
  'PENDING',
  'IN_PROGRESS',
  'AWAITING_AI',
  'COMPLETED',
  'FAILED_AI',
] as const;
export type AssessmentStatus = (typeof ASSESSMENT_STATUSES)[number];

export const CHECK_STATUSES = ['PENDING', 'DONE', 'FAILED_AI'] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

export const ENROLLMENT_TRANSITIONS: Record<EnrollmentStatus, readonly EnrollmentStatus[]> = {
  IN_PROGRESS: ['ASSESSING'],
  ASSESSING: ['APPROVED', 'FAILED'],
  APPROVED: ['CERTIFIED'],
  CERTIFIED: ['REVOKED'],
  FAILED: [],
  REVOKED: [],
};

export const ASSESSMENT_TRANSITIONS: Record<AssessmentStatus, readonly AssessmentStatus[]> = {
  PENDING: ['IN_PROGRESS', 'AWAITING_AI'],
  IN_PROGRESS: ['AWAITING_AI', 'COMPLETED'],
  AWAITING_AI: ['IN_PROGRESS', 'COMPLETED', 'FAILED_AI'],
  FAILED_AI: ['AWAITING_AI'],
  COMPLETED: [],
};

export const CHECK_TRANSITIONS: Record<CheckStatus, readonly CheckStatus[]> = {
  PENDING: ['DONE', 'FAILED_AI'],
  DONE: [],
  FAILED_AI: [],
};

export class InvalidTransitionError extends Error {
  constructor(kind: string, from: string, to: string) {
    super(`Transição inválida (${kind}): ${from} -> ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

export function assertTransition(kind: 'enrollment', from: EnrollmentStatus, to: EnrollmentStatus): void;
export function assertTransition(kind: 'assessment', from: AssessmentStatus, to: AssessmentStatus): void;
export function assertTransition(kind: 'check', from: CheckStatus, to: CheckStatus): void;
export function assertTransition(
  kind: 'enrollment' | 'assessment' | 'check',
  from: string,
  to: string,
): void {
  const tables: Record<typeof kind, Record<string, readonly string[]>> = {
    enrollment: ENROLLMENT_TRANSITIONS,
    assessment: ASSESSMENT_TRANSITIONS,
    check: CHECK_TRANSITIONS,
  };
  const table = tables[kind];
  if (!Object.hasOwn(table, from) || !table[from]!.includes(to)) throw new InvalidTransitionError(kind, from, to);
}
