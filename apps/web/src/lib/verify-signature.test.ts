import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalize } from '@cp/shared/canonical-json';
import type { CertificatePayload } from '@cp/shared/payload';
import { verifyInBrowser } from './verify-signature';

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
