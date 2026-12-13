import { describe, expect, it } from 'vitest';
import { buildModuleStates, indexChecks } from './module-states';

const at = new Date('2026-01-01T00:00:00Z');
const mods = [
  { id: 'm1', unlockRequiresModuleId: null, unlockMinScore: null, lessons: [{ id: 'a' }, { id: 'b' }] },
  { id: 'm2', unlockRequiresModuleId: 'm1', unlockMinScore: 3, lessons: [{ id: 'c' }] },
];

describe('indexChecks', () => {
  it('a primeira de cada aula (lista da mais recente para a mais antiga) é a atual; a última DONE vale para a nota', () => {
    const { latest, latestDone } = indexChecks([
      { lessonId: 'a', status: 'PENDING', aiLevel: null },
      { lessonId: 'a', status: 'DONE', aiLevel: 5 },
      { lessonId: 'a', status: 'DONE', aiLevel: 1 },
    ]);
    expect(latest.get('a')?.status).toBe('PENDING');
    expect(latestDone.get('a')?.aiLevel).toBe(5);
  });
});

describe('buildModuleStates', () => {
  it('aula só conta como concluída com completedAt e checagem DONE', () => {
    const { latestDone } = indexChecks([
      { lessonId: 'a', status: 'DONE', aiLevel: 4 },
      { lessonId: 'b', status: 'DONE', aiLevel: 2 },
    ]);
    const completedAt = new Map<string, Date | null>([
      ['a', at],
      ['b', null],
    ]);
    const states = buildModuleStates(mods, completedAt, latestDone);
    expect(states[0]!.lessons).toEqual([
      { completed: true, aiLevel: 4 },
      { completed: false, aiLevel: 2 },
    ]);
    expect(states[1]).toMatchObject({ id: 'm2', unlockRequiresModuleId: 'm1', unlockMinScore: 3 });
    expect(states[1]!.lessons).toEqual([{ completed: false, aiLevel: null }]);
  });
});
