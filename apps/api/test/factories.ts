// Assinaturas finais das factories. Os corpos entram na T7, quando o schema do Prisma existir.
import type { AssessmentType } from '@cp/shared/dto/assessment';
import type { TrailSlug } from '@cp/shared/public-code';
import type { EnrollmentStatus } from '@cp/shared/transitions';
import { NotImplementedError } from '../src/common/not-implemented.error';

export type TestUser = { id: string; name: string; email: string; role: 'STUDENT' | 'ADMIN' };
export type TestEnrollment = { id: string; userId: string; trail: TrailSlug; status: EnrollmentStatus };
export type TestAssessment = { id: string; enrollmentId: string; type: AssessmentType };

const todo = <T>(): Promise<T> => Promise.reject(new NotImplementedError('T7'));

/** Cria um aluno (ou admin) com e-mail único. */
export function createUser(o: { role?: 'STUDENT' | 'ADMIN'; name?: string } = {}): Promise<TestUser> {
  void o;
  return todo();
}

/** Cria uma matrícula. Padrão: trilha `full-stack-engineer`, status `IN_PROGRESS`, aluno novo. */
export function createEnrollment(
  o: { trail?: TrailSlug; status?: EnrollmentStatus; userId?: string } = {},
): Promise<TestEnrollment> {
  void o;
  return todo();
}

/** Conclui todas as aulas e grava checagens `DONE` com `aiLevel = avgLevel`. */
export function completeAllLessons(enrollmentId: string, avgLevel = 4): Promise<void> {
  void enrollmentId;
  void avgLevel;
  return todo();
}

/** Cria uma avaliação `COMPLETED` do tipo pedido, com a nota informada. */
export function createCompletedAssessment(
  enrollmentId: string,
  type: AssessmentType,
  score: number,
): Promise<TestAssessment> {
  void enrollmentId;
  void type;
  void score;
  return todo();
}

/** Cria o prático `COMPLETED` com `PracticalSubmission` e `aiReview` (rubrica 5/4/4/3/4). */
export function createPracticalWithReview(enrollmentId: string): Promise<TestAssessment> {
  void enrollmentId;
  return todo();
}

/** Limpa as tabelas entre os testes. */
export function resetDb(): Promise<void> {
  return todo();
}
