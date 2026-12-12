import { describe, expect, it } from 'vitest';
import { allLessonsDone, computeModuleUnlocks, type LessonState, type ModuleState } from './unlock';

const lessons = (levels: Array<number | null>, completed = true): LessonState[] =>
  levels.map((aiLevel) => ({ completed, aiLevel }));

const fundamentos = (ls: LessonState[]): ModuleState => ({
  id: 'fund',
  unlockRequiresModuleId: null,
  unlockMinScore: null,
  lessons: ls,
});
const nivel1 = (minScore: number | null = 3): ModuleState => ({
  id: 'n1',
  unlockRequiresModuleId: 'fund',
  unlockMinScore: minScore,
  lessons: lessons([null]),
});

describe('computeModuleUnlocks', () => {
  it('módulo sem pré-requisito fica liberado', () => {
    const r = computeModuleUnlocks([fundamentos(lessons([null, null, null], false)), nivel1()]);
    expect(r.get('fund')).toBe(true);
  });

  it('libera com média ≥ mínimo ([4,3,3] = 3,33)', () => {
    expect(computeModuleUnlocks([fundamentos(lessons([4, 3, 3])), nivel1()]).get('n1')).toBe(true);
  });

  it('libera na média exatamente igual ao mínimo', () => {
    expect(computeModuleUnlocks([fundamentos(lessons([3, 3, 3])), nivel1()]).get('n1')).toBe(true);
  });

  it('trava com média abaixo do mínimo ([3,2,3] = 2,67)', () => {
    expect(computeModuleUnlocks([fundamentos(lessons([3, 2, 3])), nivel1()]).get('n1')).toBe(false);
  });

  it('trava se alguma aula do pré-requisito não foi concluída', () => {
    const fund = fundamentos([...lessons([5, 5]), { completed: false, aiLevel: null }]);
    expect(computeModuleUnlocks([fund, nivel1()]).get('n1')).toBe(false);
  });

  it('sem unlockMinScore basta concluir as aulas', () => {
    expect(computeModuleUnlocks([fundamentos(lessons([null, null, null])), nivel1(null)]).get('n1')).toBe(true);
  });

  it('pré-requisito ausente trava o módulo', () => {
    expect(computeModuleUnlocks([nivel1()]).get('n1')).toBe(false);
  });

  it('pré-requisito sem aulas trava o módulo', () => {
    expect(computeModuleUnlocks([fundamentos([]), nivel1(null)]).get('n1')).toBe(false);
  });
});

describe('allLessonsDone', () => {
  it('true quando todas as aulas de todos os módulos estão concluídas', () => {
    expect(allLessonsDone([fundamentos(lessons([4])), nivel1()])).toBe(true);
  });
  it('false se alguma aula está pendente', () => {
    expect(allLessonsDone([fundamentos(lessons([4])), { ...nivel1(), lessons: lessons([null], false) }])).toBe(false);
  });
  it('false para trilha sem aulas', () => {
    expect(allLessonsDone([])).toBe(false);
    expect(allLessonsDone([fundamentos([])])).toBe(false);
  });
});
