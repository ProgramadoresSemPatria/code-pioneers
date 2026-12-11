import argon2 from 'argon2';

export const hashPassword = (password: string): Promise<string> => argon2.hash(password, { type: argon2.argon2id });

let dummyHash: Promise<string> | null = null;
/** Hash fixo (mesmos parâmetros dos reais) para igualar o custo quando o usuário não existe. */
export function getDummyHash(): Promise<string> {
  dummyHash ??= argon2.hash('senha-que-nunca-sera-usada', { type: argon2.argon2id });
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
