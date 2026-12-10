/** Converte os problemas do Zod em { campo: mensagem pt-BR }, só para os campos conhecidos. */
export function fieldErrors<K extends string>(
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey> }>,
  messages: Record<K, string>,
): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {};
  for (const issue of issues) {
    const key = issue.path[0];
    if (typeof key === 'string' && Object.hasOwn(messages, key)) {
      out[key as K] = messages[key as K];
    }
  }
  return out;
}
