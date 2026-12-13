import { publicKeyFromPrivate } from './signing';

export interface SigningKeyStore {
  signingKey: {
    findUnique(args: {
      where: { keyId: string };
      select: { publicKey: true; active: true };
    }): Promise<{ publicKey: string; active: boolean } | null>;
    /** `skipDuplicates` torna a criação atômica: quem perde a corrida não recebe P2002. */
    createMany(args: {
      data: { keyId: string; publicKey: string; active: boolean }[];
      skipDuplicates: true;
    }): Promise<unknown>;
    update(args: { where: { keyId: string }; data: { active: true } }): Promise<unknown>;
  };
}

/**
 * Garante que a chave pública ativa correspondente à chave privada Ed25519 esteja
 * registrada e ativa em `SigningKey` (ADR 0006). Nunca armazena a chave privada e nunca
 * sobrescreve uma chave pública existente sob o mesmo `keyId`; só reativa a de mesma chave pública.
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
  // Atômico: várias réplicas subindo juntas não disputam findUnique + create (P2002 no boot).
  await prisma.signingKey.createMany({
    data: [{ keyId: normalizedKeyId, publicKey, active: true }],
    skipDuplicates: true,
  });
  const existing = await prisma.signingKey.findUnique({
    where: { keyId: normalizedKeyId },
    select: { publicKey: true, active: true },
  });
  if (!existing) {
    throw new Error(`SigningKey "${normalizedKeyId}" não encontrada depois de criada`);
  }
  if (existing.publicKey !== publicKey) {
    throw new Error(
      `SigningKey "${normalizedKeyId}" já existe com outra chave pública; use um novo CERT_SIGNING_KEY_ID para rotacionar a chave (ADR 0006)`,
    );
  }
  if (!existing.active) {
    // mesma chave pública, desativada por engano: o par que está no ambiente volta a valer
    await prisma.signingKey.update({ where: { keyId: normalizedKeyId }, data: { active: true } });
  }
}
