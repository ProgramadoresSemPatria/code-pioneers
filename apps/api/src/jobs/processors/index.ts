import type { JobMap, JobName } from '@cp/shared/queues';
import { NotImplementedError } from '../../common/not-implemented.error';
import { createPracticalReview, type PracticalReviewDeps } from './practical-review';

/** `lastAttempt`: o worker diz se é a última tentativa da fila (só nela a falha vira FAILED_AI). */
export type Processors = {
  [K in JobName]: (data: JobMap[K], opts?: { lastAttempt?: boolean }) => Promise<void>;
};

const notImplemented = (task: string) => (): Promise<void> =>
  Promise.reject(new NotImplementedError(task));

/** Mapa nome do job -> processor. Cada dono troca o seu stub; a forma do mapa não muda. */
export function createProcessors(deps: PracticalReviewDeps): Processors {
  return {
    'comprehension.evaluate': notImplemented('T11'),
    'practical.review': createPracticalReview(deps),
    'interview.advance': notImplemented('T14'),
  };
}
