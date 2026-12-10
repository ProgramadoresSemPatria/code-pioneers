import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { CertificatePayload } from '@cp/shared/payload';
import { publicKeyFromPrivate, signPayload, verifyPayload } from './signing';

const newPem = () =>
  generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

const payload: CertificatePayload = {
  code: 'TLFS26ABCDEFGHJKMNP',
  holder: 'Ana Souza',
  trail: 'full-stack-engineer',
  level: 'approved',
  score: { total: 82.5, exam: 40, practical: 20, interview: 15, tracking: 7.5 },
  integrity: 'high',
  issuedAt: '2026-12-09T12:00:00.000Z',
  keyId: 'key-2026-12',
};

describe('signing', () => {
  const pem = newPem();
  const pub = publicKeyFromPrivate(pem);
  const { signature, payloadHash } = signPayload(payload, pem);

  it('assina e verifica', () => {
    expect(verifyPayload(payload, signature, pub)).toBe(true);
    expect(signature).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('payloadHash é sha256 hex', () => {
    expect(payloadHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('nota alterada falha', () => {
    const bad = { ...payload, score: { ...payload.score, total: 99 } };
    expect(verifyPayload(bad, signature, pub)).toBe(false);
  });

  it('outra chave pública falha', () => {
    expect(verifyPayload(payload, signature, publicKeyFromPrivate(newPem()))).toBe(false);
  });

  it('ordem das chaves não importa', () => {
    const reordered = Object.fromEntries(Object.entries(payload).reverse()) as CertificatePayload;
    expect(verifyPayload(reordered, signature, pub)).toBe(true);
  });

  it('lê PEM com \n escapado (formato do .env)', () => {
    const escaped = pem.trim().replace(/\n/g, '\\n');
    expect(signPayload(payload, escaped).signature).toBe(signature);
    expect(publicKeyFromPrivate(escaped)).toBe(pub);
  });

  it('entrada malformada retorna false sem lançar', () => {
    expect(verifyPayload(payload, '!!lixo!!', pub)).toBe(false);
    expect(verifyPayload(payload, signature, 'chave-invalida')).toBe(false);
    expect(verifyPayload(payload, '', '')).toBe(false);
    expect(verifyPayload({ ...payload, holder: undefined } as never, signature, pub)).toBe(false);
  });
});
