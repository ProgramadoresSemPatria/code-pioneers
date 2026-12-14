import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalize } from '../src/canonical-json.ts';
import { evidenceHash, evidenceSchema } from '../src/evidence.ts';

const evidence = {
  repoUrl: 'https://github.com/a/b',
  commitSha: 'abc123',
  skills: ['node', 'sql'],
  interviewExcerpts: [{ question: 'q?', answer: 'a ção' }],
};

describe('evidenceHash', () => {
  it('é sha256 hex do JSON canônico', async () => {
    const canonical =
      '{"commitSha":"abc123","interviewExcerpts":[{"answer":"a ção","question":"q?"}],"repoUrl":"https://github.com/a/b","skills":["node","sql"]}';
    expect(await evidenceHash(evidence)).toBe(createHash('sha256').update(canonical, 'utf8').digest('hex'));
    expect(await evidenceHash(evidence)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('é determinístico e ignora a ordem das chaves', async () => {
    const reordered = {
      skills: ['node', 'sql'],
      interviewExcerpts: [{ answer: 'a ção', question: 'q?' }],
      commitSha: 'abc123',
      repoUrl: 'https://github.com/a/b',
    };
    expect(await evidenceHash(reordered)).toBe(await evidenceHash(evidence));
  });

  it('muda com qualquer alteração (inclusive ordem de skills)', async () => {
    const base = await evidenceHash(evidence);
    expect(await evidenceHash({ ...evidence, commitSha: 'abc124' })).not.toBe(base);
    expect(await evidenceHash({ ...evidence, skills: ['sql', 'node'] })).not.toBe(base);
    expect(await evidenceHash({ ...evidence, interviewExcerpts: [] })).not.toBe(base);
  });
});

describe('evidenceHash: vetores e unicode (WebCrypto = node:crypto)', () => {
  it.each([
    ['vazio', '', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['abc', 'abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ])('vetor NIST %s via node:crypto', (_n, input, expected) => {
    expect(createHash('sha256').update(input, 'utf8').digest('hex')).toBe(expected);
  });

  it('bate com node:crypto em unicode, aspas e textos longos', async () => {
    const texts = ['ação 日本語 😀 — “aspas”', 'x'.repeat(5000), 'linha\nquebrada\t"tab"'];
    for (const t of texts) {
      const e = { repoUrl: t, commitSha: 'abc', skills: [t], interviewExcerpts: [{ question: t, answer: t }] };
      const expected = createHash('sha256').update(canonicalize(e), 'utf8').digest('hex');
      expect(await evidenceHash(e)).toBe(expected);
    }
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
