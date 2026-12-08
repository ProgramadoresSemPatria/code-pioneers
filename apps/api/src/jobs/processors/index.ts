import type { JobMap, JobName } from '@cp/shared/queues';
import { NotImplementedError } from '../../common/not-implemented.error';

export type Processors = { [K in JobName]: (data: JobMap[K]) => Promise<void> };

const notImplemented = (task: string) => (): Promise<void> =>
  Promise.reject(new NotImplementedError(task));

/** Mapa nome do job -> processor. Cada dono troca o seu stub; a forma do mapa não muda. */
export const processors: Processors = {
  'comprehension.evaluate': notImplemented('T11'),
  'practical.review': notImplemented('T13'),
  'interview.advance': notImplemented('T14'),
};
