import { randomInt } from 'node:crypto';
import argon2 from 'argon2';
import { CROCKFORD } from '@cp/shared/public-code';
import { normalizeRecoveryCode } from '@cp/shared/dto/auth';

const LENGTH = 12;

/** `XXXX-XXXX-XXXX` com 12 símbolos Crockford sorteados por `randomInt` (uniforme, sem viés de módulo). */
export function generateRecoveryCode(): string {
  let raw = '';
  for (let i = 0; i < LENGTH; i++) raw += CROCKFORD[randomInt(CROCKFORD.length)]!;
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

/** Novo código e o argon2id dele (do código normalizado). O código só existe em claro neste retorno. */
export async function createRecoveryCode(): Promise<{ code: string; hash: string }> {
  const code = generateRecoveryCode();
  return { code, hash: await hashRecoveryCode(code) };
}

export function hashRecoveryCode(code: string): Promise<string> {
  const normalized = normalizeRecoveryCode(code);
  if (normalized === null) throw new Error('código de recuperação inválido');
  return argon2.hash(normalized, { type: argon2.argon2id });
}
