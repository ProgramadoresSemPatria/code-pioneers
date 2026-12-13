import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { evidenceHash, evidenceSchema } from '../src/evidence.ts';

const evidence = {
  repoUrl: 'https://github.com/a/b',
  commitSha: 'abc123',
  skills: ['node', 'sql'],
  interviewExcerpts: [{ question: 'q?', answer: 'a ção' }],
};

describe('evidenceHash', () => {
  it('é sha256 hex do JSON canônico', () => {
    const canonical =
      '{"commitSha":"abc123","interviewExcerpts":[{"answer":"a ção","question":"q?"}],"repoUrl":"https://github.com/a/b","skills":["node","sql"]}';
    expect(evidenceHash(evidence)).toBe(createHash('sha256').update(canonical, 'utf8').digest('hex'));
    expect(evidenceHash(evidence)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('é determinístico e ignora a ordem das chaves', () => {
    const reordered = {
      skills: ['node', 'sql'],
      interviewExcerpts: [{ answer: 'a ção', question: 'q?' }],
      commitSha: 'abc123',
      repoUrl: 'https://github.com/a/b',
    };
    expect(evidenceHash(reordered)).toBe(evidenceHash(evidence));
  });

  it('muda com qualquer alteração (inclusive ordem de skills)', () => {
    const base = evidenceHash(evidence);
    expect(evidenceHash({ ...evidence, commitSha: 'abc124' })).not.toBe(base);
    expect(evidenceHash({ ...evidence, skills: ['sql', 'node'] })).not.toBe(base);
    expect(evidenceHash({ ...evidence, interviewExcerpts: [] })).not.toBe(base);
  });
});

describe('evidenceSchema', () => {
  it('aceita o formato e rejeita campo extra e mais de 2 trechos', () => {
    expect(evidenceSchema.safeParse(evidence).success).toBe(true);
    expect(evidenceSchema.safeParse({ ...evidence, extra: 1 }).success).toBe(false);
    const three = Array.from({ length: 3 }, () => ({ question: 'q', answer: 'a' }));
    expect(evidenceSchema.safeParse({ ...evidence, interviewExcerpts: three }).success).toBe(false);
  });
});
