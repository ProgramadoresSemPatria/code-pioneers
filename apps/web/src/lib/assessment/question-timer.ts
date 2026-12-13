const MAX_MS = 86_400_000;

/**
 * Tempo por questão. `enter(id)` começa a contar na questão e fecha a anterior; voltar a uma
 * questão já vista acumula. O relógio é injetado para o teste ser determinístico.
 */
export function createQuestionTimer(now: () => number = Date.now) {
  const totals = new Map<string, number>();
  let current: { id: string; since: number } | null = null;

  const elapsed = () => (current ? Math.max(0, now() - current.since) : 0);
  const clamp = (ms: number) => Math.min(MAX_MS, Math.round(ms));

  function leave() {
    if (!current) return;
    totals.set(current.id, (totals.get(current.id) ?? 0) + elapsed());
    current = null;
  }

  return {
    enter(id: string) {
      if (current?.id === id) return;
      leave();
      current = { id, since: now() };
    },
    leave,
    /** Total da questão (inclui o trecho em andamento). */
    total(id: string): number {
      const running = current?.id === id ? elapsed() : 0;
      return clamp((totals.get(id) ?? 0) + running);
    },
  };
}
