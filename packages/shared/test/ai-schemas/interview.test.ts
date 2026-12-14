import { describe, expect, it } from 'vitest';
import { interviewQuestionSchema, interviewScoreSchema } from '../../src/ai-schemas/interview.ts';

describe('ai-schemas/interview', () => {
  it('interviewQuestionSchema: 10..600 e extras', () => {
    expect(
      interviewQuestionSchema.safeParse({ question: 'Por que usou fila?', refersTo: 'src/a.ts' })
        .success,
    ).toBe(true);
    expect(interviewQuestionSchema.safeParse({ question: 'curta', refersTo: 'x' }).success).toBe(false);
    expect(
      interviewQuestionSchema.safeParse({ question: 'x'.repeat(601), refersTo: 'x' }).success,
    ).toBe(false);
    expect(
      interviewQuestionSchema.safeParse({ question: 'Pergunta longa o bastante', refersTo: 'x', a: 1 })
        .success,
    ).toBe(false);
  });

  it('interviewScoreSchema: rubrica inteira 0..5 (Foco 1)', () => {
    const ok = {
      rubric: { mastery: 5, codeConsistency: 3, depth: 0 },
      consistencyFlag: false,
      note: 'ok',
    };
    expect(interviewScoreSchema.safeParse(ok).success).toBe(true);
    for (const v of [6, '5', 1.5]) {
      expect(
        interviewScoreSchema.safeParse({ ...ok, rubric: { ...ok.rubric, depth: v } }).success,
      ).toBe(false);
    }
    expect(interviewScoreSchema.safeParse({ ...ok, consistencyFlag: 'sim' }).success).toBe(false);
    expect(interviewScoreSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
  });

  it('refersTo: caminho relativo seguro', () => {
    for (const refersTo of ['../x', '/etc/passwd', 'a\\b', 'a\nb', 'x'.repeat(301)]) {
      expect(
        interviewQuestionSchema.safeParse({ question: 'Pergunta longa o bastante', refersTo }).success,
        refersTo,
      ).toBe(false);
    }
  });
});
