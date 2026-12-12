import { publicKeyFromPrivate } from './signing';

export interface SigningKeyStore {
  signingKey: {
    upsert(args: {
      where: { keyId: string };
      create: { keyId: string; publicKey: string; active: boolean };
      update: { publicKey: string; active: boolean };
    }): Promise<unknown>;
  };
}

/**
 * Garante que a chave pública ativa correspondente à chave privada Ed25519 esteja
 * registrada em `SigningKey` (ADR 0006). Nunca armazena a chave privada.
 */
export async function ensureSigningKey(
  prisma: SigningKeyStore,
  privateKeyPem: string,
  keyId: string,
): Promise<void> {
  const normalizedKeyId = keyId.trim();
  if (normalizedKeyId.length === 0 || normalizedKeyId.length > 64) {
    throw new Error('keyId inválido para SigningKey');
  }
  const publicKey = publicKeyFromPrivate(privateKeyPem);
  await prisma.signingKey.upsert({
    where: { keyId: normalizedKeyId },
    create: { keyId: normalizedKeyId, publicKey, active: true },
    update: { publicKey, active: true },
  });
}
