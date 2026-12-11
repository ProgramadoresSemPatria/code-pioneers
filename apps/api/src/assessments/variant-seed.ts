import { createHmac } from 'node:crypto';

/**
 * Deriva a seed determinística da variante da prova a partir de `VARIANT_SECRET` e `assessmentId`
 * (ADR 0007): 4 primeiros bytes do HMAC-SHA256 como `uint32 >>> 1` (`0 .. 2^31 - 1`).
 */
export function deriveVariantSeed(secret: string, assessmentId: string): number {
  if (secret.length === 0) {
    throw new Error('VARIANT_SECRET não pode ser vazio');
  }
  if (assessmentId.length === 0) {
    throw new Error('assessmentId não pode ser vazio');
  }
  const digest = createHmac('sha256', secret).update(assessmentId).digest();
  return digest.readUInt32BE(0) >>> 1;
}
