import { describe, expect, it } from 'vitest';
import {
  certLevelSchema,
  interviewTurnRubricSchema,
  practicalRubricSchema,
  scoreBreakdownSchema,
  stageSchema,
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
    keyId: 'key-2026-12',
  };

  it('certificatePayloadSchema valida o exemplo e recusa extras', () => {
    expect(certificatePayloadSchema.safeParse(payload).success).toBe(true);
    expect(certificatePayloadSchema.safeParse({ ...payload, email: 'a@b.c' }).success).toBe(false);
    expect(certificatePayloadSchema.safeParse({ ...payload, integrity: 'x' }).success).toBe(false);
  });
});
