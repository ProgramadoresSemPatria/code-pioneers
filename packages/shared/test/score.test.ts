import { describe, expect, it } from 'vitest';
import {
  DISTINCTION_SCORE,
  MAX_TOTAL,
  PASS_SCORE,
  STAGE_MAX,
  STAGE_MIN,
  certLevelSchema,
  computeFinalScore,
  computeTrackingScore,
  interviewTurnRubricSchema,
  practicalRubricSchema,
  round1,
  scoreBreakdownSchema,
  scoreExam,
  scoreInterview,
  scorePractical,
  stageSchema,
  type InterviewTurnRubric,
  type ScoreBreakdown,
} from '../src/score.ts';
import { certificatePayloadSchema } from '../src/payload.ts';
import { trailSlugSchema } from '../src/public-code.ts';

describe('schemas de nota', () => {
  it('stage, nível e breakdown', () => {
    expect(stageSchema.options).toEqual(['exam', 'practical', 'interview', 'tracking']);
    expect(certLevelSchema.options).toEqual(['approved', 'distinction']);
    expect(
      scoreBreakdownSchema.safeParse({ exam: 17, practical: 27, interview: 31, tracking: 13 })
        .success,
    ).toBe(true);
    expect(scoreBreakdownSchema.safeParse({ exam: 17, practical: 27, interview: 31 }).success).toBe(
      false,
    );
  });

  it('breakdown recusa etapa acima do máximo, negativa ou NaN', () => {
    const ok = { exam: 20, practical: 30, interview: 35, tracking: 15 };
    expect(scoreBreakdownSchema.safeParse(ok).success).toBe(true);
    expect(scoreBreakdownSchema.safeParse({ ...ok, exam: 20.1 }).success).toBe(false);
    expect(scoreBreakdownSchema.safeParse({ ...ok, interview: 35.1 }).success).toBe(false);
    expect(scoreBreakdownSchema.safeParse({ ...ok, tracking: -1 }).success).toBe(false);
    expect(scoreBreakdownSchema.safeParse({ ...ok, practical: NaN }).success).toBe(false);
  });

  it('rubricas são inteiras de 0 a 5 e estritas', () => {
    const p = { architecture: 5, security: 4, codeQuality: 4, tests: 3, readme: 4 };
    expect(practicalRubricSchema.safeParse(p).success).toBe(true);
    expect(practicalRubricSchema.safeParse({ ...p, tests: 6 }).success).toBe(false);
    expect(practicalRubricSchema.safeParse({ ...p, tests: 2.5 }).success).toBe(false);
    expect(practicalRubricSchema.safeParse({ ...p, extra: 1 }).success).toBe(false);
    const i = { mastery: 5, codeConsistency: 0, depth: 3 };
    expect(interviewTurnRubricSchema.safeParse(i).success).toBe(true);
    expect(interviewTurnRubricSchema.safeParse({ ...i, depth: -1 }).success).toBe(false);
  });
});

describe('public-code e payload (só tipos)', () => {
  it('trailSlugSchema aceita as 3 trilhas', () => {
    expect(trailSlugSchema.options).toEqual(['full-stack-engineer', 'ai-engineer', 'data-engineer']);
  });

  const payload = {
    code: 'TLFS26-ABCD-EFGH-JKMN',
    holder: 'Ana',
    trail: 'full-stack-engineer',
    level: 'distinction',
    score: { total: 88, exam: 17, practical: 27, interview: 31, tracking: 13 },
    integrity: 'high',
    issuedAt: '2026-12-07T21:00:00.000Z',
    evidenceHash: 'a'.repeat(64),
    keyId: 'key-2026-12',
  };

  it('certificatePayloadSchema valida o exemplo e recusa extras', () => {
    expect(certificatePayloadSchema.safeParse(payload).success).toBe(true);
    expect(certificatePayloadSchema.safeParse({ ...payload, email: 'a@b.c' }).success).toBe(false);
    expect(certificatePayloadSchema.safeParse({ ...payload, integrity: 'x' }).success).toBe(false);
  });

  it('certificatePayloadSchema exige evidenceHash sha256 hex minúsculo', () => {
    const semHash: Record<string, unknown> = { ...payload };
    delete semHash.evidenceHash;
    expect(certificatePayloadSchema.safeParse(semHash).success).toBe(false);
    for (const bad of ['a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64)]) {
      expect(certificatePayloadSchema.safeParse({ ...payload, evidenceHash: bad }).success).toBe(false);
    }
  });
});

describe('constantes da política (ADR 0002)', () => {
  it('máximos somam 100 e mínimos são 50% de cada etapa', () => {
    expect(STAGE_MAX).toEqual({ exam: 20, practical: 30, interview: 35, tracking: 15 });
    expect(STAGE_MIN).toEqual({ exam: 10, practical: 15, interview: 17.5, tracking: 7.5 });
    expect(Object.values(STAGE_MAX).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('STAGE_MAX e STAGE_MIN são imutáveis', () => {
    expect(() => {
      (STAGE_MAX as unknown as { exam: number }).exam = 999;
    }).toThrow(TypeError);
    expect(() => {
      (STAGE_MIN as unknown as { exam: number }).exam = 999;
    }).toThrow(TypeError);
    expect(STAGE_MAX.exam).toBe(20);
    expect(STAGE_MIN.exam).toBe(10);
  });
});

describe('round1', () => {
  it('arredonda para 1 casa, para cima na metade', () => {
    expect(round1(8.25)).toBe(8.3);
    expect(round1(0.15)).toBe(0.2);
    expect(round1(1.15)).toBe(1.2);
    expect(round1(2.04)).toBe(2);
  });

  it('é robusto a erro de ponto flutuante', () => {
    expect(round1(0.1 + 0.2)).toBe(0.3);
    expect(round1(1.005)).toBe(1);
    expect(round1(1.005 * 10)).toBe(10); // em float vale 10.049999999999999
    expect(round1(84.9 + 0.00000000000001)).toBe(84.9);
  });
});

describe('computeFinalScore', () => {
  const b = (
    exam: number,
    practical: number,
    interview: number,
    tracking: number,
  ): ScoreBreakdown => ({
    exam,
    practical,
    interview,
    tracking,
  });

  it('17/27/31/13 → 88, distinção, nenhuma etapa reprovada', () => {
    expect(computeFinalScore(b(17, 27, 31, 13))).toEqual({
      total: 88,
      level: 'distinction',
      failedStages: [],
    });
  });

  it('20/30/17/15 → 82 mas sem nível, porque a entrevista está abaixo do mínimo', () => {
    expect(computeFinalScore(b(20, 30, 17, 15))).toEqual({
      total: 82,
      level: null,
      failedStages: ['interview'],
    });
  });

  it('fronteiras de nível com todas as etapas acima do mínimo', () => {
    expect(computeFinalScore(b(10, 15, 35, 10)).total).toBe(70);
    expect(computeFinalScore(b(10, 15, 35, 10)).level).toBe('approved');
    expect(computeFinalScore(b(20, 30, 20, 15)).total).toBe(85);
    expect(computeFinalScore(b(20, 30, 20, 15)).level).toBe('distinction');
    expect(computeFinalScore(b(20, 30, 19.9, 15)).total).toBe(84.9);
    expect(computeFinalScore(b(20, 30, 19.9, 15)).level).toBe('approved');
    expect(computeFinalScore(b(10, 15, 34.9, 10)).total).toBe(69.9);
    expect(computeFinalScore(b(10, 15, 34.9, 10)).level).toBeNull();
  });

  it('fronteiras do plano: 70 aprovado, 85,0 distinção, 84,9 aprovado', () => {
    const r70 = computeFinalScore(b(14, 21, 24.5, 10.5));
    expect(r70.total).toBe(70);
    expect(r70.level).toBe('approved');
    const r85 = computeFinalScore(b(17, 25.5, 29.8, 12.7));
    expect(r85.total).toBe(85);
    expect(r85.level).toBe('distinction');
    const r849 = computeFinalScore(b(17, 25.5, 29.7, 12.7));
    expect(r849.total).toBe(84.9);
    expect(r849.level).toBe('approved');
  });

  it('failedStages sai na ordem exam, practical, interview, tracking', () => {
    const r = computeFinalScore(b(9, 30, 35, 7));
    expect(r.failedStages).toEqual(['exam', 'tracking']);
    expect(computeFinalScore(b(0, 0, 0, 0)).failedStages).toEqual([
      'exam',
      'practical',
      'interview',
      'tracking',
    ]);
  });

  it('etapa exatamente no mínimo não reprova', () => {
    const r = computeFinalScore(b(10, 15, 17.5, 7.5));
    expect(r.failedStages).toEqual([]);
    expect(r.total).toBe(50);
    expect(r.level).toBeNull();
  });

  it('total é o arredondamento (1 casa) da soma das etapas', () => {
    expect(computeFinalScore(b(14.3, 22.8, 25.4, 10.2)).total).toBe(72.7);
    expect(computeFinalScore(b(10.1, 15.2, 20.3, 7.6)).total).toBe(53.2);
    expect(computeFinalScore(b(0.1, 0.2, 0, 0)).total).toBe(0.3);
  });
});

describe('escalas das etapas', () => {
  it('scoreExam: acertos/total × 20', () => {
    expect(scoreExam(7, 10)).toBe(14);
    expect(scoreExam(1, 3)).toBe(6.7);
    expect(scoreExam(0, 0)).toBe(0);
  });

  it('scorePractical: soma da rubrica/25 × 30', () => {
    expect(
      scorePractical({ architecture: 5, security: 4, codeQuality: 4, tests: 3, readme: 4 }),
    ).toBe(24);
    expect(
      scorePractical({ architecture: 5, security: 5, codeQuality: 5, tests: 5, readme: 5 }),
    ).toBe(30);
  });

  const turn = (n: number): InterviewTurnRubric => ({ mastery: n, codeConsistency: n, depth: n });

  it('scoreInterview: soma dos turnos/(esperados × 15) × 35', () => {
    expect(scoreInterview([turn(5), turn(5), turn(5), turn(5), turn(5)])).toBe(35);
    expect(scoreInterview([])).toBe(0);
    expect(scoreInterview([turn(5), turn(5), turn(5)])).toBe(21);
    expect(scoreInterview([turn(5), turn(5)], 2)).toBe(35);
  });

  it('computeTrackingScore: 7,5 × aulas + 7,5 × média da IA/5', () => {
    expect(computeTrackingScore({ completedLessons: 6, totalLessons: 6, avgAiLevel: 5 })).toBe(15);
    expect(computeTrackingScore({ completedLessons: 3, totalLessons: 6, avgAiLevel: 3 })).toBe(8.3);
    expect(computeTrackingScore({ completedLessons: 0, totalLessons: 0, avgAiLevel: 0 })).toBe(0);
  });
});

describe('entradas inválidas lançam erro (nunca viram nota)', () => {
  const ok = { exam: 17, practical: 27, interview: 31, tracking: 13 };
  const turn = { mastery: 5, codeConsistency: 5, depth: 5 };

  it('computeFinalScore recusa NaN, Infinity, negativo e acima do máximo', () => {
    expect(() => computeFinalScore({ ...ok, interview: Infinity })).toThrow(RangeError);
    expect(() => computeFinalScore({ ...ok, interview: NaN })).toThrow(RangeError);
    expect(() => computeFinalScore({ ...ok, exam: -1 })).toThrow(RangeError);
    expect(() => computeFinalScore({ ...ok, tracking: 15.1 })).toThrow(RangeError);
  });

  it('scoreExam recusa correct > total e valores negativos', () => {
    expect(() => scoreExam(11, 10)).toThrow(RangeError);
    expect(() => scoreExam(-1, 10)).toThrow(RangeError);
    expect(() => scoreExam(0, -1)).toThrow(RangeError);
  });

  it('scoreInterview recusa expectedTurns inválido e turnos a mais', () => {
    expect(() => scoreInterview([turn], 0)).toThrow(RangeError);
    expect(() => scoreInterview([], 0)).toThrow(RangeError);
    expect(() => scoreInterview([turn], -5)).toThrow(RangeError);
    expect(() => scoreInterview([turn], NaN)).toThrow(RangeError);
    expect(() => scoreInterview(Array.from({ length: 6 }, () => turn))).toThrow(RangeError);
  });

  it('computeTrackingScore recusa aulas concluídas a mais e média fora de 0 a 5', () => {
    const t = { completedLessons: 3, totalLessons: 6, avgAiLevel: 3 };
    expect(() => computeTrackingScore({ ...t, completedLessons: 7 })).toThrow(RangeError);
    expect(() => computeTrackingScore({ ...t, completedLessons: -1 })).toThrow(RangeError);
    expect(() => computeTrackingScore({ ...t, avgAiLevel: 5.1 })).toThrow(RangeError);
    expect(() => computeTrackingScore({ ...t, avgAiLevel: NaN })).toThrow(RangeError);
    expect(() => computeTrackingScore({ ...t, totalLessons: -1 })).toThrow(RangeError);
  });
});

describe('não finitos, contagens e rubricas (ADR 0013)', () => {
  const nonFinite = [Infinity, -Infinity, NaN];
  const t = { completedLessons: 3, totalLessons: 6, avgAiLevel: 3 };
  const turn = { mastery: 5, codeConsistency: 5, depth: 5 };
  const prac = { architecture: 5, security: 4, codeQuality: 4, tests: 3, readme: 4 };

  it.each(nonFinite)('toda função pública recusa %s', (v) => {
    expect(() => computeFinalScore({ exam: v, practical: 27, interview: 31, tracking: 13 })).toThrow(RangeError);
    expect(() => scoreExam(v, 10)).toThrow(RangeError);
    expect(() => scoreExam(v, v)).toThrow(RangeError);
    expect(() => scoreExam(1, v)).toThrow(RangeError);
    expect(() => scoreInterview([turn], v)).toThrow(RangeError);
    expect(() => computeTrackingScore({ ...t, completedLessons: v })).toThrow(RangeError);
    expect(() => computeTrackingScore({ ...t, totalLessons: v })).toThrow(RangeError);
    expect(() => computeTrackingScore({ ...t, completedLessons: v, totalLessons: v })).toThrow(RangeError);
    expect(() => computeTrackingScore({ ...t, avgAiLevel: v })).toThrow(RangeError);
    expect(() => scorePractical({ ...prac, tests: v })).toThrow(RangeError);
    expect(() => scoreInterview([{ ...turn, depth: v }])).toThrow(RangeError);
  });

  it('contagens não inteiras lançam RangeError', () => {
    expect(() => scoreExam(2.5, 10)).toThrow(RangeError);
    expect(() => scoreExam(2, 10.5)).toThrow(RangeError);
    expect(() => scoreInterview([turn], 2.5)).toThrow(RangeError);
    expect(() => computeTrackingScore({ ...t, completedLessons: 2.5 })).toThrow(RangeError);
    expect(() => computeTrackingScore({ ...t, totalLessons: 6.5 })).toThrow(RangeError);
  });

  it('avgAiLevel é média e aceita decimal', () => {
    expect(computeTrackingScore({ ...t, avgAiLevel: 2.5 })).toBe(7.5);
  });

  it('scorePractical recusa critério acima do máximo, negativo ou ausente, citando o campo', () => {
    expect(() => scorePractical({ ...prac, architecture: 99 })).toThrow(RangeError);
    expect(() => scorePractical({ ...prac, architecture: 99 })).toThrow(/architecture/);
    expect(() => scorePractical({ ...prac, security: -1 })).toThrow(/security/);
    const semReadme = { ...prac, readme: undefined } as never;
    expect(() => scorePractical(semReadme)).toThrow(RangeError);
    expect(() => scorePractical(semReadme)).toThrow(/readme/);
  });

  it('scoreInterview recusa critério acima do máximo, negativo ou ausente, citando turno e campo', () => {
    expect(() => scoreInterview([turn, { ...turn, mastery: 6 }])).toThrow(RangeError);
    expect(() => scoreInterview([turn, { ...turn, mastery: 6 }])).toThrow(/turno 2.*mastery/);
    expect(() => scoreInterview([{ ...turn, depth: -1 }])).toThrow(/depth/);
    const semCampo = { ...turn, codeConsistency: undefined } as never;
    expect(() => scoreInterview([semCampo])).toThrow(RangeError);
    expect(() => scoreInterview([semCampo])).toThrow(/codeConsistency/);
  });

  it('MAX_TOTAL é a soma dos máximos e os limiares de nível valem nas bordas', () => {
    expect(MAX_TOTAL).toBe(100);
    expect(MAX_TOTAL).toBe(Object.values(STAGE_MAX).reduce((a, b) => a + b, 0));
    expect(PASS_SCORE).toBe(70);
    expect(DISTINCTION_SCORE).toBe(85);
    // todas as etapas acima dos mínimos, na mesma proporção entre o mínimo e o máximo; só o total varia
    const at = (total: number) => {
      const minSum = Object.values(STAGE_MIN).reduce((x, y) => x + y, 0);
      const f = (total - minSum) / (MAX_TOTAL - minSum);
      const pick = (k: keyof typeof STAGE_MAX) => STAGE_MIN[k] + (STAGE_MAX[k] - STAGE_MIN[k]) * f;
      return computeFinalScore({
        exam: pick('exam'),
        practical: pick('practical'),
        interview: pick('interview'),
        tracking: pick('tracking'),
      });
    };
    expect(at(PASS_SCORE - 0.1).level).toBe(null);
    expect(at(PASS_SCORE).level).toBe('approved');
    expect(at(DISTINCTION_SCORE - 0.1).level).toBe('approved');
    expect(at(DISTINCTION_SCORE).level).toBe('distinction');
  });
});
