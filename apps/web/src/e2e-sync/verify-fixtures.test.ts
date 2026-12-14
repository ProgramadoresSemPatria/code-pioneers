import { describe, expect, it } from 'vitest';
import { canonicalize } from '@cp/shared/canonical-json';
import { generatePublicCode, normalizePublicCode } from '@cp/shared/public-code';
import { evidenceHash, type Evidence } from '@cp/shared/evidence';
import { CODES, EVIDENCE, canonical, evidenceHashOf, normalizeCode, verifyFixture } from '../../e2e/verify-fixtures.mjs';

// O .mjs duplica o JSON canônico e a regra do código (não importa TS). Estes testes impedem a divergência.
describe('canonical() de e2e/verify-fixtures.mjs = canonicalize() do shared', () => {
  const payloads: unknown[] = [
    { b: 1, a: 2 },
    { z: { y: [3, { d: 1, c: 2 }], x: null }, a: [] },
    [1, 'dois', [true, false, null], { k: 'v' }],
    { 'ção': 'ação 😀', 'a"b': 'linha\n\t\\ "aspas"', 'é': 1, e: 2 },
    { n: [0, -0, 1.5, -2.25, 1e21, 1e-7, 123456789012345680000] },
    { score: { total: 82.5, exam: 16, practical: 24, interview: 28, tracking: 14.5 }, code: 'X' },
    { B: 1, a: 2, '10': 3, '9': 4, '': 5 },
    'texto',
    42,
    null,
    true,
    {},
    [],
  ];

  it.each(payloads.map((p, i) => [i, p] as const))('payload %i', (_i, payload) => {
    expect(canonical(payload)).toBe(canonicalize(payload));
  });
});

describe('normalizeCode() de e2e/verify-fixtures.mjs = normalizePublicCode() do shared', () => {
  const gerados = ['FS', 'AI', 'DE'].flatMap((t) =>
    Array.from({ length: 5 }, (_, i) =>
      generatePublicCode(`TL${t}26`, (n) => Uint8Array.from({ length: n }, (_, j) => (i * 37 + j * 11 + t.charCodeAt(0)) % 256)),
    ),
  );
  const entradas = [
    ...Object.values(CODES),
    ...gerados,
    ...gerados.map((c) => c.toLowerCase()),
    ...gerados.map((c) => c.replaceAll('-', ' ')),
    ...gerados.map((c) => c.replaceAll('-', '').replace(/1/g, 'L').replace(/0/g, 'O')),
    '',
    'abc',
    ' ',
    'TLFS26',
    'TLXX26-DMV2-9GQY-5CKD',
    'TLFS26-DMV2-9GQY-5CKE', // dígito verificador errado
    'TLFS26-DMV2-9GQY-5CKDD',
    'TLFS26-DMV2-9GQY-5CKſ', // ſ: não pode virar ASCII
    'TLFS26-DMV2-9GQY-5CKU', // U fora do alfabeto
    'TLFS26-DMV2_9GQY-5CKD',
    'a'.repeat(65),
    "'; DROP TABLE--",
  ];

  it.each(entradas.map((e) => [e.slice(0, 40), e] as const))('%j', (_nome, entrada) => {
    expect(normalizeCode(entrada)).toBe(normalizePublicCode(entrada));
  });

  it('os códigos das fixtures são canônicos e válidos', () => {
    for (const code of Object.values(CODES)) expect(normalizeCode(code)).toBe(code);
  });
});

describe('evidenceHashOf() de e2e/verify-fixtures.mjs = evidenceHash() do shared', () => {
  const casos = [
    EVIDENCE,
    { repoUrl: '', commitSha: '', skills: [], interviewExcerpts: [] },
    { ...EVIDENCE, skills: ['ação 😀', 'a"b\n'], interviewExcerpts: [{ answer: 'é', question: 'ç' }] },
  ];
  it.each(casos.map((c, i) => [i, c] as const))('evidência %i', async (_i, evidence) => {
    expect(evidenceHashOf(evidence)).toBe(await evidenceHash(evidence));
  });

  it('o payload da fixture válida carrega o hash da evidência mostrada; a adulterada não', async () => {
    type Resp = { payload: { evidenceHash: string }; evidence: Evidence };
    const ok = verifyFixture(CODES.valid) as unknown as Resp;
    expect(ok.payload.evidenceHash).toBe(await evidenceHash(ok.evidence));
    const bad = verifyFixture(CODES.evidenceTampered) as unknown as Resp;
    expect(bad.payload.evidenceHash).not.toBe(await evidenceHash(bad.evidence));
  });
});
