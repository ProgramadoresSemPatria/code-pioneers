import type { ModuleState } from './unlock';

/** Matrícula que dá acesso às aulas (leitura). Aprovado e certificado continuam revendo o conteúdo. */
export const ACTIVE_STATUSES = ['IN_PROGRESS', 'ASSESSING', 'APPROVED', 'CERTIFIED'] as const;

/**
 * Matrícula que ainda aceita mudar o acompanhamento (progresso e checagens). Depois da finalização
 * a nota de acompanhamento fica congelada: a P16 e a emissão (P17) recalculam a partir dela (ADR 0019).
 */
export const WRITABLE_STATUSES = ['IN_PROGRESS', 'ASSESSING'] as const;

export function isWritableStatus(status: string): boolean {
  return (WRITABLE_STATUSES as readonly string[]).includes(status);
}

type CheckLike = { lessonId: string; status: string; aiLevel: number | null };

/**
 * Indexa as checagens por aula. `checks` precisa vir da mais recente para a mais antiga:
 * `latest` é a tentativa atual e `latestDone` a mais recente já avaliada (a que dá a nota).
 */
export function indexChecks<C extends CheckLike>(
  checks: readonly C[],
): { latest: Map<string, C>; latestDone: Map<string, C> } {
  const latest = new Map<string, C>();
  const latestDone = new Map<string, C>();
  for (const c of checks) {
    if (!latest.has(c.lessonId)) latest.set(c.lessonId, c);
    if (c.status === 'DONE' && !latestDone.has(c.lessonId)) latestDone.set(c.lessonId, c);
  }
  return { latest, latestDone };
}

/**
 * Estado de cada módulo para `computeModuleUnlocks`. Aula concluída = `completedAt` gravado
 * e uma checagem `DONE` (regra 3 do CONTEXT).
 */
export function buildModuleStates(
  modules: readonly {
    id: string;
    unlockRequiresModuleId: string | null;
    unlockMinScore: number | null;
    lessons: readonly { id: string }[];
  }[],
  completedAt: ReadonlyMap<string, Date | null>,
  latestDone: ReadonlyMap<string, { aiLevel: number | null }>,
): ModuleState[] {
  return modules.map((m) => ({
    id: m.id,
    unlockRequiresModuleId: m.unlockRequiresModuleId,
    unlockMinScore: m.unlockMinScore,
    lessons: m.lessons.map((l) => ({
      completed: completedAt.get(l.id) != null && latestDone.has(l.id),
      aiLevel: latestDone.get(l.id)?.aiLevel ?? null,
    })),
  }));
}
