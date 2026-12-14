import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { canonicalize } from '@cp/shared/canonical-json';
import { evidenceHash, type Evidence } from '@cp/shared/evidence';
import type { CertificatePayload } from '@cp/shared/payload';
import { evidenceMatches, keyVerdict, verifyInBrowser } from './verify-signature';

// Mesmo formato do signPayload/publicKeyFromPrivate da API: Ed25519, sign(null, canonicalize(p)), SPKI DER em base64url.
function newKey() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKey,
    publicKeyB64: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'),
  };
}

const payload: CertificatePayload = {
  code: 'TLFS26-ABCD-EFGH-JKMN',
  holder: 'Ada Lovelace',
  trail: 'full-stack-engineer',
  level: 'approved',
  score: { total: 82.5, exam: 16, practical: 24, interview: 28, tracking: 14.5 },
  integrity: 'high',
  issuedAt: '2026-12-12T10:00:00.000Z',
  keyId: 'k1',
  evidenceHash: 'a'.repeat(64),
};

const key = newKey();
const signature = sign(null, Buffer.from(canonicalize(payload), 'utf8'), key.privateKey).toString('base64url');

afterEach(() => vi.unstubAllGlobals());

describe('verifyInBrowser', () => {
  it('assinatura válida -> true', async () => {
    await expect(verifyInBrowser(payload, signature, key.publicKeyB64)).resolves.toBe(true);
  });

  it('ordem das chaves do payload não importa (JSON canônico)', async () => {
    const reordered = Object.fromEntries(Object.entries(payload).reverse()) as CertificatePayload;
    await expect(verifyInBrowser(reordered, signature, key.publicKeyB64)).resolves.toBe(true);
  });

  it('payload alterado -> false', async () => {
    const tampered = { ...payload, score: { ...payload.score, total: 99 } };
    await expect(verifyInBrowser(tampered, signature, key.publicKeyB64)).resolves.toBe(false);
  });

  it('assinatura de outra chave -> false', async () => {
    await expect(verifyInBrowser(payload, signature, newKey().publicKeyB64)).resolves.toBe(false);
  });

  it('assinatura lixo -> false', async () => {
    await expect(verifyInBrowser(payload, '!!não-é-base64url!!', key.publicKeyB64)).resolves.toBe(false);
    await expect(verifyInBrowser(payload, 'AAAA', key.publicKeyB64)).resolves.toBe(false);
    await expect(verifyInBrowser(payload, '', key.publicKeyB64)).resolves.toBe(false);
  });

  it('chave malformada -> false', async () => {
    await expect(verifyInBrowser(payload, signature, 'AAAA')).resolves.toBe(false);
    await expect(verifyInBrowser(payload, signature, '###')).resolves.toBe(false);
    await expect(verifyInBrowser(payload, signature, '')).resolves.toBe(false);
  });

  it('sem Ed25519 no navegador (NotSupportedError) -> unsupported', async () => {
    const importKey = vi.fn().mockRejectedValue(new DOMException('no', 'NotSupportedError'));
    vi.stubGlobal('crypto', { subtle: { importKey, verify: vi.fn() } });
    await expect(verifyInBrowser(payload, signature, key.publicKeyB64)).resolves.toBe('unsupported');
  });

  it('sem crypto.subtle -> unsupported', async () => {
    vi.stubGlobal('crypto', {});
    await expect(verifyInBrowser(payload, signature, key.publicKeyB64)).resolves.toBe('unsupported');
  });
});

describe('evidenceMatches', () => {
  const evidence: Evidence = {
    repoUrl: 'https://github.com/ada/desafio-pratico',
    commitSha: 'a1b2c3d',
    skills: ['TypeScript'],
    interviewExcerpts: [{ question: 'q', answer: 'a' }],
  };
  let withHash: { evidenceHash: string };
  beforeAll(async () => {
    withHash = { evidenceHash: await evidenceHash(evidence) };
  });

  it('hash confere -> true; ordem das chaves não importa', async () => {
    await expect(evidenceMatches(evidence, withHash)).resolves.toBe(true);
    await expect(evidenceMatches(Object.fromEntries(Object.entries(evidence).reverse()) as Evidence, withHash)).resolves.toBe(true);
  });

  it('qualquer campo alterado -> false', async () => {
    await expect(evidenceMatches({ ...evidence, commitSha: 'ffffff' }, withHash)).resolves.toBe(false);
    await expect(evidenceMatches({ ...evidence, skills: [...evidence.skills, 'Go'] }, withHash)).resolves.toBe(false);
    await expect(
      evidenceMatches({ ...evidence, interviewExcerpts: [{ question: 'q', answer: 'b' }] }, withHash),
    ).resolves.toBe(false);
    await expect(evidenceMatches(evidence, { evidenceHash: 'a'.repeat(64) })).resolves.toBe(false);
  });

  it('sem crypto.subtle (contexto inseguro) -> unsupported, sem lançar', async () => {
    vi.stubGlobal('crypto', {});
    await expect(evidenceMatches(evidence, withHash)).resolves.toBe('unsupported');
  });
});

describe('keyVerdict', () => {
  const issuedAt = '2026-12-12T10:00:00.000Z';
  it('ativa e sem aposentadoria -> active', () => {
    expect(keyVerdict({ active: true, retiredAt: null }, issuedAt)).toEqual({ kind: 'active' });
  });
  it('inativa sem data -> retired sem data', () => {
    expect(keyVerdict({ active: false, retiredAt: null }, issuedAt)).toEqual({ kind: 'retired', retiredAt: null });
  });
  it('emitido antes da aposentadoria -> retired com a data', () => {
    const retiredAt = '2026-12-20T00:00:00.000Z';
    expect(keyVerdict({ active: false, retiredAt }, issuedAt)).toEqual({ kind: 'retired', retiredAt });
  });
  it('emitido no instante ou depois da aposentadoria -> retired-before-issue', () => {
    expect(keyVerdict({ active: false, retiredAt: issuedAt }, issuedAt).kind).toBe('retired-before-issue');
    expect(keyVerdict({ active: false, retiredAt: '2026-12-01T00:00:00.000Z' }, issuedAt).kind).toBe(
      'retired-before-issue',
    );
  });
  it('retiredAt preenchido mesmo com active=true ainda vale a regra da data', () => {
    expect(keyVerdict({ active: true, retiredAt: '2026-12-01T00:00:00.000Z' }, issuedAt).kind).toBe(
      'retired-before-issue',
    );
  });
});
