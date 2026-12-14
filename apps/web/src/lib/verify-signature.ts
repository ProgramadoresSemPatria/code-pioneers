import { canonicalize } from '@cp/shared/canonical-json';
import { evidenceHash, type Evidence } from '@cp/shared/evidence';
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

/**
 * As evidências mostradas batem com o hash que está dentro do payload assinado (ADR 0028)?
 * `'unsupported'` quando não há `crypto.subtle` (contexto inseguro): não dá para conferir, e isso não é divergência.
 */
export async function evidenceMatches(
  evidence: Evidence,
  payload: Pick<CertificatePayload, 'evidenceHash'>,
): Promise<boolean | 'unsupported'> {
  if (!(globalThis as { crypto?: Crypto }).crypto?.subtle) return 'unsupported';
  try {
    return (await evidenceHash(evidence)) === payload.evidenceHash;
  } catch {
    return 'unsupported';
  }
}

export type KeyVerdict =
  | { kind: 'active' }
  | { kind: 'retired'; retiredAt: string | null } // assinou antes da aposentadoria (ou aposentada sem data)
  | { kind: 'retired-before-issue'; retiredAt: string }; // emitido depois da aposentadoria: não confiável

/** Regra da chave do `payload.keyId` (assinado): ver ADR 0028. */
export function keyVerdict(
  key: { active: boolean; retiredAt: string | null },
  issuedAt: string,
): KeyVerdict {
  if (key.retiredAt === null) return key.active ? { kind: 'active' } : { kind: 'retired', retiredAt: null };
  const issued = Date.parse(issuedAt);
  const retired = Date.parse(key.retiredAt);
  if (Number.isNaN(issued) || Number.isNaN(retired) || issued >= retired) {
    return { kind: 'retired-before-issue', retiredAt: key.retiredAt };
  }
  return { kind: 'retired', retiredAt: key.retiredAt };
}
