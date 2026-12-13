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
  evidenceHash: 'a'.repeat(64),
  keyId: 'key-2026-12',
};

describe('signing', () => {
  const pem = newPem();
  const pub = publicKeyFromPrivate(pem);
  const { signature, payloadHash } = signPayload(payload, pem);

  it('a assinatura cobre o evidenceHash (trocar o hash invalida)', () => {
    expect(verifyPayload({ ...payload, evidenceHash: 'b'.repeat(64) }, signature, pub)).toBe(false);
  });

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

  it.each([
    ['aspas duplas', '"'],
    ['aspas simples', "'"],
  ])('tolera valor com %s em volta e espaços', (_n, q) => {
    const wrapped = `  ${q}${pem.trim().replace(/\n/g, '\\n')}${q}\n`;
    expect(publicKeyFromPrivate(wrapped)).toBe(pub);
    expect(signPayload(payload, wrapped).signature).toBe(signature);
  });

  it('valor lixo gera mensagem clara, sem o valor', () => {
    const junk = 'segredo-lixo-123';
    let message = '';
    try {
      publicKeyFromPrivate(junk);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toBe(
      'CERT_SIGNING_PRIVATE_KEY inválida: esperado PEM PKCS#8 Ed25519 (gere com pnpm keys:generate e cole sem aspas)',
    );
    expect(message).not.toContain(junk);
  });

  it('campo extra no payload é recusado', () => {
    expect(() => signPayload({ ...payload, extra: 'x' } as never, pem)).toThrow();
    expect(() =>
      signPayload({ ...payload, score: { ...payload.score, extra: 1 } } as never, pem),
    ).toThrow();
  });

  it.each([
    ['rsa', () => generateKeyPairSync('rsa', { modulusLength: 2048 })],
    ['ec', () => generateKeyPairSync('ec', { namedCurve: 'P-256' })],
  ] as const)('recusa chave %s', (type, gen) => {
    const { privateKey, publicKey } = gen();
    const bad = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    let message = '';
    try {
      signPayload(payload, bad);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toBe(`CERT_SIGNING_PRIVATE_KEY must be an Ed25519 key (got ${type})`);
    expect(message).not.toContain('PRIVATE KEY');
    const badPub = publicKey.export({ type: 'spki', format: 'der' }).toString('base64url');
    expect(verifyPayload(payload, signature, badPub)).toBe(false);
  });

  it('entrada malformada retorna false sem lançar', () => {
    expect(verifyPayload(payload, '!!lixo!!', pub)).toBe(false);
    expect(verifyPayload(payload, signature, 'chave-invalida')).toBe(false);
    expect(verifyPayload(payload, '', '')).toBe(false);
    expect(verifyPayload({ ...payload, holder: undefined } as never, signature, pub)).toBe(false);
  });
});
