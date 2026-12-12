/** Regras puras de desbloqueio de módulos (sem Nest nem Prisma). */
export type LessonState = { completed: boolean; aiLevel: number | null };
export type ModuleState = {
  id: string;
  unlockRequiresModuleId: string | null;
  unlockMinScore: number | null;
  lessons: LessonState[];
};

/**
 * Sem pré-requisito: liberado. Com pré-requisito: todas as aulas dele concluídas e média de aiLevel
 * ≥ unlockMinScore (null = só exige concluir). Pré-requisito ausente ou sem aulas: travado.
 */
export function computeModuleUnlocks(mods: ModuleState[]): Map<string, boolean> {
  const byId = new Map(mods.map((m) => [m.id, m]));
  const result = new Map<string, boolean>();
  for (const m of mods) {
    if (m.unlockRequiresModuleId === null) {
      result.set(m.id, true);
      continue;
    }
    const req = byId.get(m.unlockRequiresModuleId);
    if (!req || req.lessons.length === 0 || !req.lessons.every((l) => l.completed)) {
      result.set(m.id, false);
      continue;
    }
    if (m.unlockMinScore === null) {
      result.set(m.id, true);
      continue;
    }
    const levels = req.lessons.map((l) => l.aiLevel);
    if (levels.some((v) => v === null)) {
      result.set(m.id, false);
      continue;
    }
    const avg = (levels as number[]).reduce((a, b) => a + b, 0) / levels.length;
    result.set(m.id, avg >= m.unlockMinScore);
  }
  return result;
}

/** Todas as aulas concluídas. Trilha sem aulas: false. */
export function allLessonsDone(mods: ModuleState[]): boolean {
  const all = mods.flatMap((m) => m.lessons);
  return all.length > 0 && all.every((l) => l.completed);
}
