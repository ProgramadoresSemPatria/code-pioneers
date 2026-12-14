// JSON canônico: chaves ordenadas (code unit), sem espaços. Sem node:*, roda no navegador.
export function canonicalize(value: unknown): string {
  if (value === undefined) throw new Error('canonicalize: undefined não é permitido');
  if (typeof value === 'function' || typeof value === 'symbol') {
    throw new Error(`canonicalize: ${typeof value} não é permitido`);
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new Error(`canonicalize: número deve ser finito (recebeu ${value})`);
  }
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  // Array.from visita posições vazias de arrays esparsos como undefined.
  if (Array.isArray(value)) return `[${Array.from(value, canonicalize).join(',')}]`;
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error('canonicalize: só objetos simples são permitidos (sem Date, Map, Set, classes)');
  }
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`)
    .join(',')}}`;
}
