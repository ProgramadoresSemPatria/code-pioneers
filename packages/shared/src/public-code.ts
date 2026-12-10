import { z } from 'zod';

export const trailSlugSchema = z.enum(['full-stack-engineer', 'ai-engineer', 'data-engineer']);
export type TrailSlug = z.infer<typeof trailSlugSchema>;

/** Alfabeto Crockford base32: sem I, L, O, U. */
export const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const TRAIL_CODE: Record<TrailSlug, 'FS' | 'AI' | 'DE'> = {
  'full-stack-engineer': 'FS',
  'ai-engineer': 'AI',
  'data-engineer': 'DE',
};

const PREFIX_RE = /^TL(FS|AI|DE)\d{2}$/;
const BODY_LEN = 12; // 11 aleatórios + 1 verificador
const MAX_INPUT_LEN = 64; // a entrada vem do /verify público

/** 'TL' + código da trilha + 2 últimos dígitos do ano em UTC. */
export function codePrefix(slug: TrailSlug, issuedAt: Date): string {
  const yy = String(issuedAt.getUTCFullYear() % 100).padStart(2, '0');
  return `TL${TRAIL_CODE[slug]}${yy}`;
}

function isCrockford(s: string): boolean {
  for (const ch of s) if (!CROCKFORD.includes(ch)) return false;
  return true;
}

/** Dígito verificador Luhn mod 32 sobre 11 símbolos Crockford. */
export function checkChar(body11: string): string {
  if (body11.length !== 11 || !isCrockford(body11)) {
    throw new Error('checkChar: o corpo precisa ter 11 caracteres Crockford');
  }
  const body = body11;
  let factor = 2;
  let sum = 0;
  for (let i = body.length - 1; i >= 0; i--) {
    const addend = factor * CROCKFORD.indexOf(body[i]!);
    factor = factor === 2 ? 1 : 2;
    sum += Math.floor(addend / 32) + (addend % 32);
  }
  return CROCKFORD[(32 - (sum % 32)) % 32]!;
}

function format(prefix: string, body12: string): string {
  return `${prefix}-${body12.slice(0, 4)}-${body12.slice(4, 8)}-${body12.slice(8, 12)}`;
}

/** 'TLFS26-XXXX-XXXX-XXXX'. `randomBytes` é injetado para manter o módulo puro e testável. */
export function generatePublicCode(prefix: string, randomBytes: (n: number) => Uint8Array): string {
  if (!PREFIX_RE.test(prefix)) throw new Error('generatePublicCode: prefixo inválido');
  const bytes = randomBytes(11);
  if (bytes.length < 11) throw new Error('generatePublicCode: bytes insuficientes');
  let body = '';
  for (let i = 0; i < 11; i++) {
    // 256 é múltiplo de 32, então `byte % 32` é uniforme (sem viés de módulo).
    body += CROCKFORD[bytes[i]! % 32]!;
  }
  return format(prefix, body + checkChar(body));
}

/** Forma canônica com hífens, ou null. Tolera caixa, espaços, hífens e O/I/L no corpo. */
export function normalizePublicCode(input: string): string | null {
  if (typeof input !== 'string' || input.length > MAX_INPUT_LEN) return null;
  // Só ASCII: toUpperCase() de Unicode viraria ASCII ('ſ'→'S', 'ı'→'I', 'ß'→'SS') e burlaria a allowlist.
  if (!/^[0-9A-Za-z \t\r\n-]*$/.test(input)) return null;
  const clean = input.replace(/[ \t\r\n-]+/g, '').toUpperCase();
  if (clean.length !== 6 + BODY_LEN) return null;
  const prefix = clean.slice(0, 6);
  if (!PREFIX_RE.test(prefix)) return null;
  // Só o corpo é corrigido (O→0, I/L→1); o prefixo nunca é mapeado.
  const body = clean.slice(6).replace(/O/g, '0').replace(/[IL]/g, '1');
  if (!isCrockford(body)) return null;
  if (body[11] !== checkChar(body.slice(0, 11))) return null;
  return format(prefix, body);
}

export function isValidPublicCode(code: string): boolean {
  return typeof code === 'string' && normalizePublicCode(code) === code;
}
