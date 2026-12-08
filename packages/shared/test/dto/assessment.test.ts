import { describe, expect, it } from 'vitest';
import {
  assessmentViewSchema,
  examStartResponseSchema,
  examSubmitResultSchema,
  examSubmitSchema,
  interviewTurnSchema,
  practicalSubmitSchema,
} from '../../src/dto/assessment.ts';

describe('dto/assessment', () => {
  it('examStartResponseSchema: sem gabarito', () => {
    const ok = {
      assessmentId: 'a1',
      questions: [{ questionId: 'q1', statement: 'Pergunta?', options: ['a', 'b', 'c', 'd'] }],
    };
    expect(examStartResponseSchema.safeParse(ok).success).toBe(true);
    const leaked = { ...ok, questions: [{ ...ok.questions[0], answer: 1 }] };
    expect(examStartResponseSchema.safeParse(leaked).success).toBe(false);
    expect(JSON.stringify(examStartResponseSchema.shape)).not.toContain('answer');
  });

  it('examSubmitSchema e resultado', () => {
    const a = { questionId: 'q1', optionIndex: 2, timeSpentMs: 1500 };
    expect(examSubmitSchema.safeParse({ answers: [a] }).success).toBe(true);
    expect(examSubmitSchema.safeParse({ answers: [] }).success).toBe(false);
    expect(examSubmitSchema.safeParse({ answers: [{ ...a, optionIndex: 4 }] }).success).toBe(false);
    expect(examSubmitSchema.safeParse({ answers: Array(11).fill(a) }).success).toBe(false);
    expect(examSubmitResultSchema.safeParse({ score: 14, correct: 7, total: 10 }).success).toBe(true);
  });

  it('practicalSubmitSchema: só URL https', () => {
    expect(practicalSubmitSchema.safeParse({ repoUrl: 'https://github.com/a/b' }).success).toBe(true);
    expect(practicalSubmitSchema.safeParse({ repoUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(practicalSubmitSchema.safeParse({ repoUrl: 'http://github.com/a/b' }).success).toBe(false);
    expect(practicalSubmitSchema.safeParse({ repoUrl: 'x' }).success).toBe(false);
  });

  it('interviewTurnSchema: 1..4000', () => {
    expect(interviewTurnSchema.safeParse({ text: 'a' }).success).toBe(true);
    expect(interviewTurnSchema.safeParse({ text: '' }).success).toBe(false);
    expect(interviewTurnSchema.safeParse({ text: 'a'.repeat(4001) }).success).toBe(false);
  });

  it('assessmentViewSchema: turnos sem rubricScores', () => {
    const v = {
      id: 'a1',
      type: 'INTERVIEW',
      status: 'IN_PROGRESS',
      score: null,
      maxScore: 35,
      turns: [{ turnNo: 1, speaker: 'AI', text: 'Por que?' }],
    };
    expect(assessmentViewSchema.safeParse(v).success).toBe(true);
    const leaked = { ...v, turns: [{ ...v.turns[0], rubricScores: { mastery: 5 } }] };
    expect(assessmentViewSchema.safeParse(leaked).success).toBe(false);
    expect(assessmentViewSchema.safeParse({ ...v, type: 'OTHER' }).success).toBe(false);
  });

  it('assessmentViewSchema: review do prático não expõe os pontos da entrevista', () => {
    const v = {
      id: 'a2',
      type: 'PRACTICAL',
      status: 'COMPLETED',
      score: 24,
      maxScore: 30,
      review: {
        rubric: { architecture: 5, security: 4, codeQuality: 4, tests: 3, readme: 4 },
        comments: ['ok'],
        skills: ['node'],
      },
    };
    expect(assessmentViewSchema.safeParse(v).success).toBe(true);
    const leaked = { ...v, review: { ...v.review, decisionPoints: [] } };
    expect(assessmentViewSchema.safeParse(leaked).success).toBe(false);
  });

  it('repoUrl: só https://github.com/{owner}/{repo}', () => {
    const okUrls = [
      'https://github.com/a/b',
      'https://github.com/a/b.git',
      'https://github.com/a/b/',
      'https://github.com/a-b/c.d_e',
    ];
    for (const repoUrl of okUrls) {
      expect(practicalSubmitSchema.safeParse({ repoUrl }).success, repoUrl).toBe(true);
    }
    const bad = [
      'https://169.254.169.254/latest/meta-data',
      'https://gitlab.com/a/b',
      'https://github.com/a/b/tree/x',
      'https://user:pw@github.com/a/b',
      'https://github.com/a',
      'https://github.com/-/b?x=1',
      'https://github.com/a/b#frag',
      `https://github.com/${'a'.repeat(40)}/b`,
      `https://github.com/a/${'b'.repeat(101)}`,
      'https://github.com.evil.com/a/b',
    ];
    for (const repoUrl of bad) {
      expect(practicalSubmitSchema.safeParse({ repoUrl }).success, repoUrl).toBe(false);
    }
  });

  it('examSubmitSchema recusa questionId repetido', () => {
    const a = { questionId: 'q1', optionIndex: 0, timeSpentMs: 1 };
    expect(examSubmitSchema.safeParse({ answers: [a, { ...a }] }).success).toBe(false);
    expect(examSubmitSchema.safeParse({ answers: [a, { ...a, questionId: 'q2' }] }).success).toBe(
      true,
    );
  });
});
