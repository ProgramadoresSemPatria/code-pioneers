import type { JobMap, JobName } from '@cp/shared/queues';
import { NotImplementedError } from '../../common/not-implemented.error';
import { createComprehensionProcessor, type ComprehensionDeps } from './comprehension';
import { createInterviewAdvance, type InterviewAdvanceDeps } from './interview-advance';
import { createPracticalReview, type PracticalReviewDeps } from './practical-review';

export type Processors = {
  [K in JobName]: (data: JobMap[K]) => Promise<void>;
};

const notImplemented = (task: string) => (): Promise<void> =>
  Promise.reject(new NotImplementedError(task));

/** Mapa nome do job -> processor com stubs (testes e quem ainda não injeta dependências). */
export const processors: Processors = {
  'comprehension.evaluate': notImplemented('T11'),
  'practical.review': notImplemented('T13'),
  'interview.advance': notImplemented('T14'),
};

export type ProcessorDeps = ComprehensionDeps & PracticalReviewDeps & InterviewAdvanceDeps;

/** Mapa de produção: todos os processors reais da fila `ai`. */
export function createProcessors(deps: ProcessorDeps): Processors {
  return {
    ...processors,
    'comprehension.evaluate': createComprehensionProcessor(deps),
    'practical.review': createPracticalReview(deps),
    'interview.advance': createInterviewAdvance(deps),
  };
}
