import { describe, expect, it } from 'vitest';
import { generatedQuestionsSchema } from '../../src/ai-schemas/questions.ts';

const q = (o: object = {}) => ({
  statement: 'Qual status HTTP indica criação?',
  options: ['200', '201', '204', '404'],
  answer: 1,
  difficulty: 'EASY',
  moduleTitle: 'Fundamentos',
  ...o,
});

describe('ai-schemas/questions', () => {
  it('aceita questões válidas', () => {
    expect(generatedQuestionsSchema.safeParse({ questions: [q()] }).success).toBe(true);
  });

  it('recusa 3 opções, answer fora de 0..3, dificuldade inválida e extras', () => {
    for (const bad of [
      { options: ['a', 'b', 'c'] },
      { answer: 4 },
      { answer: '1' },
      { difficulty: 'X' },
      { reviewed: true },
    ]) {
      expect(generatedQuestionsSchema.safeParse({ questions: [q(bad)] }).success).toBe(false);
    }
  });

  it('recusa lista vazia ou com mais de 20', () => {
    expect(generatedQuestionsSchema.safeParse({ questions: [] }).success).toBe(false);
    expect(generatedQuestionsSchema.safeParse({ questions: Array(21).fill(q()) }).success).toBe(
      false,
    );
  });
});
