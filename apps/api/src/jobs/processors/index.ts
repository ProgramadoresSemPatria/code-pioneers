import type { JobMap, JobName } from '@cp/shared/queues';
import { NotImplementedError } from '../../common/not-implemented.error';
import { createComprehensionProcessor, type ComprehensionDeps } from './comprehension';

export type Processors = { [K in JobName]: (data: JobMap[K]) => Promise<void> };

const notImplemented = (task: string) => (): Promise<void> =>
  Promise.reject(new NotImplementedError(task));

/** Mapa nome do job -> processor com stubs (testes e quem ainda não injeta dependências). */
export const processors: Processors = {
  'comprehension.evaluate': notImplemented('T11'),
  'practical.review': notImplemented('T13'),
  'interview.advance': notImplemented('T14'),
};

export type ProcessorDeps = ComprehensionDeps;

/** Mapa de produção: o que já tem processor real entra aqui; o resto continua stub. */
export function createProcessors(deps: ProcessorDeps): Processors {
  return {
    ...processors,
    'comprehension.evaluate': createComprehensionProcessor(deps),
  };
}
