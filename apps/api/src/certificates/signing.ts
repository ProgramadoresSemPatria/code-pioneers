import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { canonicalize } from '@cp/shared/canonical-json';
import type { CertificatePayload } from '@cp/shared/payload';

// A chave vem do .env em uma linha: PEM entre aspas com "\n" literal (ver keys:generate).
const privateKey = (pem: string) => createPrivateKey(pem.replace(/\\n/g, '\n'));

export function signPayload(
  p: CertificatePayload,
  privateKeyPem: string,
): { signature: string; payloadHash: string } {
  const data = Buffer.from(canonicalize(p), 'utf8');
  return {
    signature: sign(null, data, privateKey(privateKeyPem)).toString('base64url'),
    payloadHash: createHash('sha256').update(data).digest('hex'),
  };
}

export function verifyPayload(
  p: CertificatePayload,
  signature: string,
  publicKeySpkiB64url: string,
): boolean {
  try {
    const key = createPublicKey({
      key: Buffer.from(publicKeySpkiB64url, 'base64url'),
      format: 'der',
      type: 'spki',
    });
    return verify(null, Buffer.from(canonicalize(p), 'utf8'), key, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

export function publicKeyFromPrivate(privateKeyPem: string): string {
  return createPublicKey(privateKey(privateKeyPem))
    .export({ type: 'spki', format: 'der' })
    .toString('base64url');
}
