import { describe, expect, it } from 'vitest';
import {
  finalizeResultSchema,
  finalizeSchema,
  releaseViewSchema,
  resultViewSchema,
} from '../../src/dto/result.ts';

const breakdown = { exam: 17, practical: 27, interview: 31, tracking: 13 };
const release = {
  url: 'https://app.example.com/certificado/liberar#' + 'a'.repeat(43),
  code: 'ABCD-EFGH-JKMN',
  expiresAt: '2026-12-14T21:00:00.000Z',
};

describe('dto/result', () => {
  it('finalizeSchema', () => {
    expect(finalizeSchema.safeParse({ shareEvidence: true }).success).toBe(true);
    expect(finalizeSchema.safeParse({ shareEvidence: 'sim' }).success).toBe(false);
    expect(finalizeSchema.safeParse({}).success).toBe(false);
  });

  it('releaseViewSchema: código no formato XXXX-XXXX-XXXX', () => {
    expect(releaseViewSchema.safeParse(release).success).toBe(true);
    expect(releaseViewSchema.safeParse({ ...release, code: 'abcd' }).success).toBe(false);
    expect(releaseViewSchema.safeParse({ ...release, code: 'ABCD-EFGH-JKMU' }).success).toBe(false);
  });

  it('finalizeResultSchema: aprovado com release e reprovado sem', () => {
    const passed = {
      result: 'passed',
      total: 88,
      level: 'distinction',
      breakdown,
      failedStages: [],
      release,
    };
    expect(finalizeResultSchema.safeParse(passed).success).toBe(true);
    const failed = {
      result: 'failed',
      total: 82,
      level: null,
      breakdown: { ...breakdown, interview: 17 },
      failedStages: ['interview'],
    };
    expect(finalizeResultSchema.safeParse(failed).success).toBe(true);
    expect(finalizeResultSchema.safeParse({ ...failed, failedStages: ['x'] }).success).toBe(false);
    expect(finalizeResultSchema.safeParse({ ...failed, extra: 1 }).success).toBe(false);
  });

  it('releaseViewSchema.url: https, ou http só em localhost/127.0.0.1', () => {
    const u = (url: string) => releaseViewSchema.safeParse({ ...release, url }).success;
    const tk = 'a'.repeat(43);
    expect(u(`https://app.example.com/certificado/liberar#${tk}`)).toBe(true);
    expect(u(`http://localhost:3000/certificado/liberar#${tk}`)).toBe(true);
    expect(u(`http://127.0.0.1:3000/certificado/liberar#${tk}`)).toBe(true);
    expect(u(`http://exemplo.com/certificado/liberar#${tk}`)).toBe(false);
    expect(u(`http://localhost.evil.com/certificado/liberar#${tk}`)).toBe(false);
    expect(u('javascript:alert(1)')).toBe(false);
    expect(releaseViewSchema.safeParse({ ...release, url: 'http://x.com/a' }).success).toBe(false);
    expect(releaseViewSchema.safeParse({ ...release, url: 'javascript:alert(1)' }).success).toBe(
      false,
    );
  });

  it('releaseViewSchema.url: só aceita o token no fragmento (ADR 0029)', () => {
    const u = (url: string) => releaseViewSchema.safeParse({ ...release, url }).success;
    const tk = 'a'.repeat(43);
    const base = 'https://app.example.com';
    expect(u(`${base}/certificado/liberar/${tk}`)).toBe(false); // token no path (formato antigo)
    expect(u(`${base}/certificado/liberar`)).toBe(false); // sem token
    expect(u(`${base}/certificado/liberar#`)).toBe(false);
    expect(u(`${base}/certificado/liberar#curto`)).toBe(false);
    expect(u(`${base}/certificado/liberar?token=${tk}`)).toBe(false);
    expect(u(`${base}/certificado/liberar?x=1#${tk}`)).toBe(false);
    expect(u(`${base}/certificado/liberar/#${tk}`)).toBe(false);
    expect(u(`${base}/outra/rota#${tk}`)).toBe(false);
    expect(u(`${base}/verify/X#${tk}`)).toBe(false);
  });

  describe('resultViewSchema', () => {
    const base = {
      enrollmentId: 'e1',
      status: 'FAILED',
      trail: { slug: 'full-stack-engineer', name: 'Full Stack' },
      result: 'failed',
      total: 62.5,
      level: null,
      breakdown,
      failedStages: ['interview'],
      certificate: null,
    };
    it('aceita reprovado, aprovado e certificado com código', () => {
      expect(resultViewSchema.safeParse(base).success).toBe(true);
      expect(
        resultViewSchema.safeParse({ ...base, status: 'APPROVED', result: 'passed', level: 'approved', failedStages: [] })
          .success,
      ).toBe(true);
      expect(
        resultViewSchema.safeParse({
          ...base,
          status: 'CERTIFIED',
          result: 'passed',
          level: 'distinction',
          failedStages: [],
          certificate: { code: 'TLFS26-ABCD-EFGH-JKMN', status: 'VALID' },
        }).success,
      ).toBe(true);
    });
    it('certificate aceita REVOKED e recusa status desconhecido ou ausente', () => {
      const c = (certificate: unknown) => resultViewSchema.safeParse({ ...base, certificate }).success;
      expect(c({ code: 'TLFS26-ABCD-EFGH-JKMN', status: 'REVOKED' })).toBe(true);
      expect(c({ code: 'TLFS26-ABCD-EFGH-JKMN', status: 'PENDING' })).toBe(false);
      expect(c({ code: 'TLFS26-ABCD-EFGH-JKMN' })).toBe(false);
    });
    it('recusa status ativo, campo extra (release/token) e certificado com chaves a mais', () => {
      expect(resultViewSchema.safeParse({ ...base, status: 'IN_PROGRESS' }).success).toBe(false);
      expect(resultViewSchema.safeParse({ ...base, release: release }).success).toBe(false);
      expect(resultViewSchema.safeParse({ ...base, token: 'x' }).success).toBe(false);
      expect(resultViewSchema.safeParse({ ...base, certificate: { code: 'A', status: 'VALID', hash: 'x' } }).success).toBe(false);
      expect(resultViewSchema.safeParse({ ...base, trail: { slug: 'x', name: 'y' } }).success).toBe(false);
      expect(resultViewSchema.safeParse({ ...base, failedStages: ['x'] }).success).toBe(false);
    });
  });
});
