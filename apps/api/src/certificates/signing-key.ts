import { publicKeyFromPrivate } from './signing';

export interface SigningKeyStore {
  signingKey: {
    findUnique(args: {
      where: { keyId: string };
      select: { publicKey: true; active: true };
    }): Promise<{ publicKey: string; active: boolean } | null>;
    create(args: {
      data: { keyId: string; publicKey: string; active: boolean };
    }): Promise<unknown>;
  };
}

/**
 * Garante que a chave pública ativa correspondente à chave privada Ed25519 esteja
 * registrada em `SigningKey` (ADR 0006). Nunca armazena a chave privada e nunca
 * sobrescreve uma chave pública existente sob o mesmo `keyId`.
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
  const existing = await prisma.signingKey.findUnique({
    where: { keyId: normalizedKeyId },
    select: { publicKey: true, active: true },
  });
  if (!existing) {
    await prisma.signingKey.create({
      data: { keyId: normalizedKeyId, publicKey, active: true },
    });
    return;
  }
  if (existing.publicKey !== publicKey) {
    throw new Error(
      `SigningKey "${normalizedKeyId}" já existe com outra chave pública; use um novo CERT_SIGNING_KEY_ID para rotacionar a chave (ADR 0006)`,
    );
  }
}
