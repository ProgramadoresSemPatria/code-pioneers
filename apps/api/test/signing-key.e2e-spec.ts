import { generateKeyPairSync } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ensureSigningKey } from '../src/certificates/signing-key';
import { publicKeyFromPrivate } from '../src/certificates/signing';
import { disconnectTestPrisma, getTestPrisma, resetDb } from './factories';

const newPem = (): string =>
  generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

describe('ensureSigningKey no banco (#36)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it('várias chamadas concorrentes (réplicas subindo juntas) → sem P2002 e uma só linha ativa', async () => {
    const pem = newPem();
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => ensureSigningKey(prisma, pem, 'key-concorrente')),
    );
    expect(results.map((r) => r.status)).toEqual(Array(8).fill('fulfilled'));
    const rows = await prisma.signingKey.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ keyId: 'key-concorrente', publicKey: publicKeyFromPrivate(pem), active: true });
  });

  it('chave desativada não é reativada (nem com a mesma chave pública); chave diferente lança outro erro', async () => {
    const pem = newPem();
    await ensureSigningKey(prisma, pem, 'key-a');
    await prisma.signingKey.update({ where: { keyId: 'key-a' }, data: { active: false } });

    await expect(ensureSigningKey(prisma, pem, 'key-a')).rejects.toThrow(/está desativada; use um novo CERT_SIGNING_KEY_ID/);
    expect((await prisma.signingKey.findUniqueOrThrow({ where: { keyId: 'key-a' } })).active).toBe(false);

    await expect(ensureSigningKey(prisma, newPem(), 'key-a')).rejects.toThrow(/outra chave pública/i);
  });

  it('chave aposentada (retiredAt) não é reutilizada nem reativada', async () => {
    const pem = newPem();
    await ensureSigningKey(prisma, pem, 'key-r');
    await prisma.signingKey.update({
      where: { keyId: 'key-r' },
      data: { active: false, retiredAt: new Date('2026-12-13T10:00:00.000Z') },
    });
    await expect(ensureSigningKey(prisma, pem, 'key-r')).rejects.toThrow(/foi aposentada; use um novo CERT_SIGNING_KEY_ID/);
    const row = await prisma.signingKey.findUniqueOrThrow({ where: { keyId: 'key-r' } });
    expect(row.active).toBe(false);
  });
});
