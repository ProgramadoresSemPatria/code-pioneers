import argon2 from 'argon2';

/** Parâmetros fixos do argon2id (os padrões atuais da lib, explícitos para não mudarem numa atualização). */
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 4,
} as const;

/** Usado em senhas, códigos de recuperação e no hash fixo. */
export const argonHash = (plain: string): Promise<string> => argon2.hash(plain, ARGON2_OPTIONS);

export const hashPassword = argonHash;

let dummyHash: Promise<string> | null = null;
/** Hash fixo (mesmos parâmetros dos reais) para igualar o custo quando o usuário não existe. */
export function getDummyHash(): Promise<string> {
  dummyHash ??= argonHash('senha-que-nunca-sera-usada');
  return dummyHash;
}

/** `argon2.verify` que nunca lança: hash malformado ou erro interno → false. */
export async function safeVerify(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}
