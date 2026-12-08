import { describe, expect, it } from 'vitest';
import { practicalReviewSchema } from '../../src/ai-schemas/practical.ts';

const dp = { file: 'src/a.ts', topic: 'cache', question: 'Por que cache aqui?' };
const ok = () => ({
  rubric: { architecture: 5, security: 4, codeQuality: 4, tests: 3, readme: 4 },
  comments: ['bom'],
  skills: ['node'],
  decisionPoints: [dp, dp, dp],
});

describe('ai-schemas/practical', () => {
  it('aceita a forma válida', () => {
    expect(practicalReviewSchema.safeParse(ok()).success).toBe(true);
  });

  it('recusa rubrica fora de 0..5 ou não inteira ou string (Foco 1)', () => {
    for (const v of [6, -1, 2.5, '5']) {
      const r = ok();
      (r.rubric as Record<string, unknown>).tests = v;
      expect(practicalReviewSchema.safeParse(r).success).toBe(false);
    }
  });

  it('limites: comments ≤ 10, skills 1..8, decisionPoints 3..5', () => {
    expect(practicalReviewSchema.safeParse({ ...ok(), comments: Array(11).fill('x') }).success).toBe(
      false,
    );
    expect(practicalReviewSchema.safeParse({ ...ok(), skills: [] }).success).toBe(false);
    expect(practicalReviewSchema.safeParse({ ...ok(), skills: Array(9).fill('x') }).success).toBe(
      false,
    );
    expect(practicalReviewSchema.safeParse({ ...ok(), decisionPoints: [dp, dp] }).success).toBe(
      false,
    );
    expect(
      practicalReviewSchema.safeParse({ ...ok(), decisionPoints: Array(6).fill(dp) }).success,
    ).toBe(false);
  });

  it('campos extras recusados', () => {
    expect(practicalReviewSchema.safeParse({ ...ok(), total: 24 }).success).toBe(false);
    expect(
      practicalReviewSchema.safeParse({ ...ok(), decisionPoints: [dp, dp, { ...dp, x: 1 }] }).success,
    ).toBe(false);
  });

  it('decisionPoints[].file: caminho relativo seguro de até 300 caracteres', () => {
    for (const file of ['../x', 'a/../b', '/etc/passwd', 'a\\b', 'a\u0000b', 'x'.repeat(301)]) {
      const r = { ...ok(), decisionPoints: [{ ...dp, file }, dp, dp] };
      expect(practicalReviewSchema.safeParse(r).success, file).toBe(false);
    }
    expect(
      practicalReviewSchema.safeParse({
        ...ok(),
        decisionPoints: [{ ...dp, file: 'src/a..b.ts' }, dp, dp],
      }).success,
    ).toBe(true);
  });
});
