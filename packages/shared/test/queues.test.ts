import { describe, expect, it } from 'vitest';
import { INTERVIEW_TURNS, JOB_OPTS, QUEUE, type JobName, type JobMap } from '../src/queues.ts';

describe('queues', () => {
  it('a fila é só da IA e a entrevista tem 5 turnos', () => {
    expect(QUEUE).toEqual({ ai: 'ai' });
    expect(INTERVIEW_TURNS).toBe(5);
  });

  it('JOB_OPTS: 3 tentativas, backoff exponencial de 2000 ms, removeOnComplete 1000, removeOnFail 7 dias', () => {
    expect(JOB_OPTS).toEqual({
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: 1000,
      removeOnFail: { age: 7 * 24 * 3600 },
    });
  });

  it('JobMap tem os 3 jobs de IA (checagem de tipo)', () => {
    const names: JobName[] = ['comprehension.evaluate', 'practical.review', 'interview.advance'];
    const data: JobMap['comprehension.evaluate'] = { checkId: 'c1' };
    expect(names).toHaveLength(3);
    expect(data.checkId).toBe('c1');
  });
});
