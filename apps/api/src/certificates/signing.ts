import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { canonicalize } from '@cp/shared/canonical-json';
import { certificatePayloadSchema, type CertificatePayload } from '@cp/shared/payload';

// A chave vem do .env em uma linha: PEM entre aspas com "\n" literal (ver keys:generate).
const privateKey = (pem: string) => {
  const key = createPrivateKey(pem.replace(/\\n/g, '\n'));
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error(
      `CERT_SIGNING_PRIVATE_KEY must be an Ed25519 key (got ${key.asymmetricKeyType})`,
    );
  }
  return key;
};

export function signPayload(
  p: CertificatePayload,
  privateKeyPem: string,
): { signature: string; payloadHash: string } {
  // Valida em runtime: campo extra recusado, nunca entra no certificado assinado.
  const data = Buffer.from(canonicalize(certificatePayloadSchema.parse(p)), 'utf8');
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
    if (key.asymmetricKeyType !== 'ed25519') return false;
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
