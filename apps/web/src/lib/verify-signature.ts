import { canonicalize } from '@cp/shared/canonical-json';
import type { CertificatePayload } from '@cp/shared/payload';

const B64URL = /^[A-Za-z0-9_-]*$/;

/** base64url -> bytes, ou null se malformado. Sem Buffer: roda no navegador. */
function fromB64url(input: string): Uint8Array<ArrayBuffer> | null {
  if (!B64URL.test(input) || input.length % 4 === 1) return null;
  try {
    const bin = atob(input.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/**
 * Confere no navegador a assinatura Ed25519 do payload (JSON canônico, ADR do certificado).
 * `'unsupported'` quando o navegador não tem Ed25519 em WebCrypto; entradas malformadas dão `false`.
 */
export async function verifyInBrowser(
  payload: CertificatePayload,
  signatureB64url: string,
  publicKeySpkiB64url: string,
): Promise<boolean | 'unsupported'> {
  const subtle: SubtleCrypto | undefined = (globalThis as { crypto?: Crypto }).crypto?.subtle;
  if (!subtle) return 'unsupported';

  const der = fromB64url(publicKeySpkiB64url);
  const sig = fromB64url(signatureB64url);
  if (!der || !sig || der.length === 0 || sig.length === 0) return false;

  let key: CryptoKey;
  try {
    key = await subtle.importKey('spki', der, { name: 'Ed25519' }, false, ['verify']);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotSupportedError') return 'unsupported';
    return false; // SPKI inválido ou chave que não é Ed25519
  }

  try {
    const data = new TextEncoder().encode(canonicalize(payload));
    return await subtle.verify({ name: 'Ed25519' }, key, sig, data);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'NotSupportedError') return 'unsupported';
    return false;
  }
}
