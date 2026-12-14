// Fixtures de /verify com assinatura Ed25519 REAL. Usadas pelo fake-api.mjs (servidor) e pelo verify.spec.ts.
// Par de chaves só de teste, derivado de uma semente fixa (PKCS8 = prefixo fixo + semente de 32 bytes).
import { Buffer } from 'node:buffer';
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';

const seed = createHash('sha256').update('code-pioneers-e2e-verify-fixture').digest();
const privateKey = createPrivateKey({
  key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
  format: 'der',
  type: 'pkcs8',
});

export const KEY_ID = 'e2e-k1';

// sha256 hex do JSON canônico das evidências (= evidenceHash do @cp/shared/evidence; o teste de sincronia compara).
export function evidenceHashOf(evidence) {
  return createHash('sha256').update(canonical(evidence), 'utf8').digest('hex');
}

export const EVIDENCE = {
  repoUrl: 'https://github.com/ada/desafio-pratico',
  commitSha: 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0',
  skills: ['TypeScript', 'Testes automatizados'],
  interviewExcerpts: [
    { question: 'Como você trata erros em filas?', answer: 'Uso retentativas com <b>backoff</b> e fila morta.' },
  ],
};
export const PUBLIC_KEY = createPublicKey(privateKey)
  .export({ type: 'spki', format: 'der' })
  .toString('base64url');

// Mesmo JSON canônico do @cp/shared/canonical-json (chaves ordenadas, sem espaços).
export function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  return `{${Object.keys(v)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
    .join(',')}}`;
}

// Mesma regra do normalizePublicCode do @cp/shared/public-code (a API usa a mesma em /verify/:code).
// Duplicada porque o .mjs não importa TS; src/e2e-sync/verify-fixtures.test.ts compara as duas.
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const isCrockford = (s) => [...s].every((ch) => CROCKFORD.includes(ch));

function checkChar(body11) {
  let factor = 2;
  let sum = 0;
  for (let i = body11.length - 1; i >= 0; i--) {
    const addend = factor * CROCKFORD.indexOf(body11[i]);
    factor = factor === 2 ? 1 : 2;
    sum += Math.floor(addend / 32) + (addend % 32);
  }
  return CROCKFORD[(32 - (sum % 32)) % 32];
}

/** Forma canônica 'TLFS26-XXXX-XXXX-XXXX', ou null se o código é malformado. */
export function normalizeCode(input) {
  if (typeof input !== 'string' || input.length > 64) return null;
  if (!/^[0-9A-Za-z \t\r\n-]*$/.test(input)) return null;
  const clean = input.replace(/[ \t\r\n-]+/g, '').toUpperCase();
  if (clean.length !== 18) return null;
  const prefix = clean.slice(0, 6);
  if (!/^TL(FS|AI|DE)\d{2}$/.test(prefix)) return null;
  const body = clean.slice(6).replace(/O/g, '0').replace(/[IL]/g, '1');
  if (!isCrockford(body)) return null;
  if (body[11] !== checkChar(body.slice(0, 11))) return null;
  return `${prefix}-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

export const CODES = {
  valid: 'TLFS26-DMV2-9GQY-5CKD',
  badSignature: 'TLFS26-T18F-PX4B-JS0G',
  tampered: 'TLFS26-7ENW-3AHR-Z6DK',
  revoked: 'TLFS26-MV29-GQY5-CKTN',
  unknown: 'TLFS26-18FP-X4BJ-S07T',
  codeMismatch: 'TLFS26-ENW3-AHRZ-6DMW', // a API devolve o payload (assinado) de OUTRO código
  keyMismatch: 'TLFS26-V29G-QY5C-KT1Z', // keyId do envelope difere do keyId do payload
  evidenceTampered: 'TLFS26-W3KD-8FHP-2QX2', // evidência mostrada difere da que foi assinada (hash)
};

function payloadFor(code, overrides = {}) {
  return {
    code,
    holder: 'Ada Lovelace',
    trail: 'full-stack-engineer',
    level: 'approved',
    score: { total: 82.5, exam: 16, practical: 24, interview: 28, tracking: 14.5 },
    integrity: 'high',
    issuedAt: '2026-12-12T10:00:00.000Z',
    keyId: KEY_ID,
    evidenceHash: evidenceHashOf(EVIDENCE),
    ...overrides,
  };
}

function response(
  code,
  { status = 'VALID', revokedReason = null, signatureValid = true, tamper = false, tamperEvidence = false, payloadCode = code, envelopeKeyId = KEY_ID } = {},
) {
  const payload = payloadFor(payloadCode);
  const signature = sign(null, Buffer.from(canonical(payload), 'utf8'), privateKey).toString('base64url');
  return {
    status,
    revokedReason,
    // Adulterado: o payload mostrado difere do que foi assinado, a assinatura é a original.
    payload: tamper ? payloadFor(code, { score: { ...payload.score, total: 99.9 } }) : payload,
    signature,
    keyId: envelopeKeyId,
    signatureValid,
    // Adulterada: a assinatura e o evidenceHash assinado são os originais; só o texto mostrado muda.
    evidence: tamperEvidence ? { ...EVIDENCE, skills: [...EVIDENCE.skills, 'Kubernetes'] } : EVIDENCE,
    verificationsCount: 3,
  };
}

/** Resposta de GET /verify/:code por código, ou null (404). */
export function verifyFixture(code) {
  switch (code) {
    case CODES.valid:
      return response(code);
    case CODES.badSignature:
      return response(code, { signatureValid: false });
    case CODES.tampered:
      return response(code, { tamper: true });
    case CODES.evidenceTampered:
      return response(code, { tamperEvidence: true });
    case CODES.revoked:
      return response(code, { status: 'REVOKED', revokedReason: 'Fraude comprovada na entrevista' });
    case CODES.codeMismatch:
      return response(code, { payloadCode: CODES.valid });
    case CODES.keyMismatch:
      return response(code, { envelopeKeyId: 'outra-chave' });
    default:
      return null;
  }
}
