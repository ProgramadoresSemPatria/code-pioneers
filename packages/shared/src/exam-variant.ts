export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';

export type ExamPoolItem = {
  id: string;
  difficulty: Difficulty;
  optionCount: number;
};

/** `optionOrder[exibido] = índice original` */
export type ExamVariantItem = {
  questionId: string;
  optionOrder: number[];
};

const DIFFICULTIES: readonly Difficulty[] = ['EASY', 'MEDIUM', 'HARD'];

export const EXAM_MIX = Object.freeze({
  EASY: 4,
  MEDIUM: 4,
  HARD: 2,
} as const satisfies Record<Difficulty, number>);

/** PRNG determinístico no intervalo `[0, 1)` (ADR 0007). */
export function mulberry32(seed: number): () => number {
  if (!Number.isFinite(seed)) {
    throw new RangeError(`seed deve ser um número finito: ${seed}`);
  }
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fisherYates<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Monta a variante determinística da prova (10 questões no mix 4/4/2 + ordem embaralhada
 * das alternativas) sem mutar o `pool` recebido.
 */
export function buildExamVariant(seed: number, pool: readonly ExamPoolItem[]): ExamVariantItem[] {
  if (!Number.isFinite(seed)) {
    throw new RangeError(`seed deve ser um número finito: ${seed}`);
  }

  const sortedPool = [...pool].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const buckets: Record<Difficulty, ExamPoolItem[]> = {
    EASY: [],
    MEDIUM: [],
    HARD: [],
  };

  let prevId: string | undefined;
  for (const item of sortedPool) {
    if (item.id === prevId) {
      throw new Error(`questão duplicada no pool: "${item.id}"`);
    }
    prevId = item.id;

    if (!Number.isInteger(item.optionCount) || item.optionCount < 2) {
      throw new RangeError(
        `optionCount inválido na questão "${item.id}": esperado inteiro >= 2, recebeu ${item.optionCount}`,
      );
    }
    buckets[item.difficulty].push(item);
  }

  for (const difficulty of DIFFICULTIES) {
    const required = EXAM_MIX[difficulty];
    const available = buckets[difficulty].length;
    if (available < required) {
      throw new Error(
        `Pool insuficiente para ${difficulty}: precisa de ${required}, recebeu ${available}`,
      );
    }
  }

  const rng = mulberry32(seed);
  const selected: ExamPoolItem[] = [];

  for (const difficulty of DIFFICULTIES) {
    const shuffled = fisherYates(buckets[difficulty], rng);
    selected.push(...shuffled.slice(0, EXAM_MIX[difficulty]));
  }

  const orderedQuestions = fisherYates(selected, rng);

  return orderedQuestions.map((item) => {
    const indices = Array.from({ length: item.optionCount }, (_, idx) => idx);
    return {
      questionId: item.id,
      optionOrder: fisherYates(indices, rng),
    };
  });
}
