import { generateKeyPairSync } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { PrismaClient } from '../prisma/prisma';
import { CertificatesModule } from './certificates.module';
import { publicKeyFromPrivate } from './signing';
import { ensureSigningKey, issuedWithinKeyLifetime, type SigningKeyStore } from './signing-key';

function createEd25519PrivatePem(): string {
  const { privateKey } = generateKeyPairSync('ed25519');
  return privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
}

function createFakeStore() {
  const rows = new Map<string, { keyId: string; publicKey: string; active: boolean; retiredAt?: Date | null }>();
  const store: SigningKeyStore = {
    signingKey: {
      findUnique(args) {
        const existing = rows.get(args.where.keyId);
        return Promise.resolve(
          existing
            ? { publicKey: existing.publicKey, active: existing.active, retiredAt: existing.retiredAt ?? null }
            : null,
        );
      },
      createMany(args) {
        // skipDuplicates: atômico, como no banco (não há await entre checar e gravar)
        for (const row of args.data) {
          if (!rows.has(row.keyId)) rows.set(row.keyId, { ...row });
        }
        return Promise.resolve({ count: args.data.length });
      },
    },
  };
  return { rows, store };
}

describe('ensureSigningKey', () => {
  it('cria SigningKey ativa com a chave pública derivada e nunca grava a privada', async () => {
    const privatePem = createEd25519PrivatePem();
    const expectedPublicKey = publicKeyFromPrivate(privatePem);
    const { rows, store } = createFakeStore();

    await ensureSigningKey(store, privatePem, 'key-2026-01');

    expect(rows.size).toBe(1);
    const saved = rows.get('key-2026-01');
    expect(saved).toEqual({
      keyId: 'key-2026-01',
      publicKey: expectedPublicKey,
      active: true,
    });
    expect(JSON.stringify(saved)).not.toContain('PRIVATE KEY');
    expect(JSON.stringify(saved)).not.toContain(privatePem);
  });

  it('é idempotente ao rodar duas vezes com a mesma chave', async () => {
    const privatePem = createEd25519PrivatePem();
    const expectedPublicKey = publicKeyFromPrivate(privatePem);
    const { rows, store } = createFakeStore();

    await ensureSigningKey(store, privatePem, 'key-2026-01');
    await ensureSigningKey(store, privatePem, 'key-2026-01');

    expect(rows.size).toBe(1);
    expect(rows.get('key-2026-01')).toEqual({
      keyId: 'key-2026-01',
      publicKey: expectedPublicKey,
      active: true,
    });
  });

  it('lança erro explícito se o mesmo keyId já existir com outra chave pública (ADR 0006)', async () => {
    const firstPem = createEd25519PrivatePem();
    const secondPem = createEd25519PrivatePem();
    const { rows, store } = createFakeStore();

    await ensureSigningKey(store, firstPem, 'key-2026-01');

    await expect(ensureSigningKey(store, secondPem, 'key-2026-01')).rejects.toThrow(
      /key-2026-01|outra chave pública/i,
    );
    // Não sobrescreveu a chave pública original
    expect(rows.get('key-2026-01')?.publicKey).toBe(publicKeyFromPrivate(firstPem));
  });

  it('duas chamadas concorrentes com a mesma chave terminam sem erro e com uma só linha', async () => {
    const privatePem = createEd25519PrivatePem();
    const { rows, store } = createFakeStore();

    await Promise.all([
      ensureSigningKey(store, privatePem, 'key-2026-01'),
      ensureSigningKey(store, privatePem, 'key-2026-01'),
    ]);

    expect(rows.size).toBe(1);
    expect(rows.get('key-2026-01')?.active).toBe(true);
  });

  it('chave desativada com a mesma chave pública: lança e não reativa', async () => {
    const privatePem = createEd25519PrivatePem();
    const { rows, store } = createFakeStore();
    await ensureSigningKey(store, privatePem, 'key-2026-01');
    rows.get('key-2026-01')!.active = false;

    await expect(ensureSigningKey(store, privatePem, 'key-2026-01')).rejects.toThrow(
      'SigningKey "key-2026-01" está desativada; use um novo CERT_SIGNING_KEY_ID (ADR 0006)',
    );
    expect(rows.get('key-2026-01')?.active).toBe(false);
  });

  it('chave com retiredAt preenchido: lança com erro claro, mesmo se active=true', async () => {
    const privatePem = createEd25519PrivatePem();
    const { rows, store } = createFakeStore();
    await ensureSigningKey(store, privatePem, 'key-2026-01');
    rows.get('key-2026-01')!.retiredAt = new Date('2026-12-13T10:00:00.000Z');

    await expect(ensureSigningKey(store, privatePem, 'key-2026-01')).rejects.toThrow(
      'SigningKey "key-2026-01" foi aposentada; use um novo CERT_SIGNING_KEY_ID (ADR 0028)',
    );
  });

  it('não reativa nem sobrescreve chave inativa de outra chave pública', async () => {
    const firstPem = createEd25519PrivatePem();
    const { rows, store } = createFakeStore();
    await ensureSigningKey(store, firstPem, 'key-2026-01');
    rows.get('key-2026-01')!.active = false;

    await expect(ensureSigningKey(store, createEd25519PrivatePem(), 'key-2026-01')).rejects.toThrow(
      /outra chave pública/i,
    );
    expect(rows.get('key-2026-01')).toMatchObject({ publicKey: publicKeyFromPrivate(firstPem), active: false });
  });

  it('recusa keyId vazio ou chave privada inválida', async () => {
    const privatePem = createEd25519PrivatePem();
    const { store } = createFakeStore();

    await expect(ensureSigningKey(store, privatePem, '   ')).rejects.toThrow(/keyId/i);
    await expect(ensureSigningKey(store, 'not-a-pem', 'key-2026-01')).rejects.toThrow();
  });
});

describe('CertificatesModule.onModuleInit', () => {
  const originalKey = process.env.CERT_SIGNING_PRIVATE_KEY;
  const originalKeyId = process.env.CERT_SIGNING_KEY_ID;

  afterEach(() => {
    if (originalKey === undefined) delete process.env.CERT_SIGNING_PRIVATE_KEY;
    else process.env.CERT_SIGNING_PRIVATE_KEY = originalKey;
    if (originalKeyId === undefined) delete process.env.CERT_SIGNING_KEY_ID;
    else process.env.CERT_SIGNING_KEY_ID = originalKeyId;
  });

  it('registra SigningKey no boot quando variáveis de assinatura estão definidas', async () => {
    const privatePem = createEd25519PrivatePem();
    process.env.CERT_SIGNING_PRIVATE_KEY = privatePem;
    process.env.CERT_SIGNING_KEY_ID = 'key-boot-01';
    const { rows, store } = createFakeStore();

    const mod = new CertificatesModule(store as unknown as PrismaClient);
    await mod.onModuleInit();

    expect(rows.get('key-boot-01')).toEqual({
      keyId: 'key-boot-01',
      publicKey: publicKeyFromPrivate(privatePem),
      active: true,
    });
  });

  it('não falha no boot quando variáveis de assinatura estão ausentes', async () => {
    delete process.env.CERT_SIGNING_PRIVATE_KEY;
    delete process.env.CERT_SIGNING_KEY_ID;
    const { rows, store } = createFakeStore();

    const mod = new CertificatesModule(store as unknown as PrismaClient);
    await expect(mod.onModuleInit()).resolves.toBeUndefined();
    expect(rows.size).toBe(0);
  });
});

describe('issuedWithinKeyLifetime (ADR 0028)', () => {
  const retired = new Date('2026-12-13T10:00:00.000Z');
  it('sem retiredAt vale', () => {
    expect(issuedWithinKeyLifetime(new Date('2030-01-01T00:00:00.000Z'), null)).toBe(true);
  });
  it('emitido antes de retiredAt vale; no instante exato ou depois, não', () => {
    expect(issuedWithinKeyLifetime(new Date('2026-12-13T09:59:59.999Z'), retired)).toBe(true);
    expect(issuedWithinKeyLifetime(retired, retired)).toBe(false);
    expect(issuedWithinKeyLifetime(new Date('2026-12-14T00:00:00.000Z'), retired)).toBe(false);
  });
});
