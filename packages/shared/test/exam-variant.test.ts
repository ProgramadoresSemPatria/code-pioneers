import { describe, expect, it } from 'vitest';
import {
  EXAM_MIX,
  buildExamVariant,
  mulberry32,
  type Difficulty,
  type ExamPoolItem,
  type ExamVariantItem,
} from '../src/exam-variant.ts';

function gen(difficulty: Difficulty, count: number, optionCount = 4): ExamPoolItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `${difficulty.toLowerCase()}-${i + 1}`,
    difficulty,
    optionCount,
  }));
}

function makeFullPool(optionCount = 4): ExamPoolItem[] {
  return [
    ...gen('EASY', 8, optionCount),
    ...gen('MEDIUM', 8, optionCount),
    ...gen('HARD', 4, optionCount),
  ];
}

function countByDifficulty(
  variant: ExamVariantItem[],
  pool: ExamPoolItem[],
): Record<Difficulty, number> {
  const byId = new Map(pool.map((item) => [item.id, item.difficulty]));
  const counts: Record<Difficulty, number> = { EASY: 0, MEDIUM: 0, HARD: 0 };
  for (const item of variant) {
    const diff = byId.get(item.questionId);
    if (!diff) throw new Error(`questão desconhecida: ${item.questionId}`);
    counts[diff] += 1;
  }
  return counts;
}

describe('mulberry32', () => {
  it('é determinístico para a mesma seed e produz valores em [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());

    expect(seqA).toEqual(seqB);
    for (const value of seqA) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('produz sequências diferentes para seeds diferentes', () => {
    const a = mulberry32(42);
    const b = mulberry32(43);
    const seqA = Array.from({ length: 10 }, () => a());
    const seqB = Array.from({ length: 10 }, () => b());

    expect(seqA).not.toEqual(seqB);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'recusa seed não finita (%s)',
    (badSeed) => {
      expect(() => mulberry32(badSeed)).toThrow(RangeError);
    },
  );
});

describe('buildExamVariant', () => {
  it('gera 10 itens no mix exato 4 EASY / 4 MEDIUM / 2 HARD a partir de um pool 8/8/4', () => {
    const pool = makeFullPool();
    const variant = buildExamVariant(42, pool);

    expect(EXAM_MIX).toEqual({ EASY: 4, MEDIUM: 4, HARD: 2 });
    expect(variant).toHaveLength(10);
    expect(new Set(variant.map((v) => v.questionId)).size).toBe(10);
    expect(countByDifficulty(variant, pool)).toEqual({ EASY: 4, MEDIUM: 4, HARD: 2 });
  });

  it('é determinístico para a mesma seed e varia para seeds diferentes', () => {
    const pool = makeFullPool();
    const v1 = buildExamVariant(42, pool);
    const v2 = buildExamVariant(42, pool);
    const v3 = buildExamVariant(43, pool);

    expect(v2).toEqual(v1);
    expect(v3).not.toEqual(v1);
  });

  it('é determinístico independente da ordem do pool', () => {
    const pool = makeFullPool();
    const reversed = [...pool].reverse();
    const interleaved = pool.filter((_, idx) => idx % 2 === 1).concat(pool.filter((_, idx) => idx % 2 === 0));

    const base = buildExamVariant(42, pool);

    expect(buildExamVariant(42, reversed)).toEqual(base);
    expect(buildExamVariant(42, interleaved)).toEqual(base);
  });

  it('lança erro quando há IDs duplicados no pool', () => {
    const pool = makeFullPool();
    const duplicateId = pool[0]!.id;
    const withDuplicate = [...pool, { ...pool[0]! }];

    expect(() => buildExamVariant(42, withDuplicate)).toThrow(`questão duplicada no pool: "${duplicateId}"`);
  });

  it('gera optionOrder como permutação válida de 0..optionCount-1 para cada item', () => {
    const pool = makeFullPool(4);
    const variant = buildExamVariant(42, pool);

    for (const item of variant) {
      expect(item.optionOrder).toHaveLength(4);
      expect([...item.optionOrder].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    }
  });

  it('lança erro quando falta questão em qualquer faixa (EASY, MEDIUM ou HARD)', () => {
    expect(() =>
      buildExamVariant(1, [...gen('EASY', 3), ...gen('MEDIUM', 8), ...gen('HARD', 4)]),
    ).toThrow(/EASY/);

    expect(() =>
      buildExamVariant(1, [...gen('EASY', 8), ...gen('MEDIUM', 3), ...gen('HARD', 4)]),
    ).toThrow(/MEDIUM/);

    expect(() =>
      buildExamVariant(1, [...gen('EASY', 8), ...gen('MEDIUM', 8), ...gen('HARD', 1)]),
    ).toThrow(/HARD/);
  });

  it('não muta o array pool original nem seus itens', () => {
    const pool = makeFullPool();
    const snapshot = structuredClone(pool);

    buildExamVariant(42, pool);

    expect(pool).toEqual(snapshot);
  });

  it('valida seed finita e optionCount inteiro >= 2', () => {
    const pool = makeFullPool();

    expect(() => buildExamVariant(Number.NaN, pool)).toThrow(RangeError);
    expect(() => buildExamVariant(Number.POSITIVE_INFINITY, pool)).toThrow(RangeError);

    const invalidOptionCount = [...pool];
    invalidOptionCount[0] = { ...invalidOptionCount[0]!, optionCount: 1 };
    expect(() => buildExamVariant(42, invalidOptionCount)).toThrow(RangeError);

    const fractionalOptionCount = [...pool];
    fractionalOptionCount[0] = { ...fractionalOptionCount[0]!, optionCount: 2.5 };
    expect(() => buildExamVariant(42, fractionalOptionCount)).toThrow(RangeError);
  });
});
