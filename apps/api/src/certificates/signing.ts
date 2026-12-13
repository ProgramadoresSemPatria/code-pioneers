import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { canonicalize } from '@cp/shared/canonical-json';
import { certificatePayloadSchema, type CertificatePayload } from '@cp/shared/payload';

// A chave vem do .env em uma linha: PEM com "\n" literal (ver keys:generate). Painéis como o do
// Railway guardam as aspas do valor literalmente, então removemos um par envolvente.
const INVALID_KEY_MESSAGE =
  'CERT_SIGNING_PRIVATE_KEY inválida: esperado PEM PKCS#8 Ed25519 (gere com pnpm keys:generate e cole sem aspas)';

const unquote = (value: string): string => {
  const v = value.trim();
  if (v.length >= 2) {
    const first = v[0];
    if ((first === '"' || first === "'") && v[v.length - 1] === first) return v.slice(1, -1);
  }
  return v;
};

const privateKey = (pem: string) => {
  let key;
  try {
    key = createPrivateKey(unquote(pem).replace(/\\n/g, '\n'));
  } catch {
    // Nunca inclui o valor nem o erro do OpenSSL (pode ecoar trechos da chave).
    throw new Error(INVALID_KEY_MESSAGE);
  }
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
