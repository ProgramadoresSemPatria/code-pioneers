export type AiMode = 'live' | 'mock';

/**
 * Falha fechado: só `live` ou `mock` explícitos. Ausente, vazio ou desconhecido lança,
 * e `mock` é proibido em produção (evita nota fabricada por fixture).
 */
export function resolveAiMode(env: { AI_MODE?: string; NODE_ENV?: string }): AiMode {
  const mode = env.AI_MODE;
  if (mode !== 'live' && mode !== 'mock') throw new Error('AI_MODE deve ser live ou mock');
  if (mode === 'mock' && env.NODE_ENV === 'production') {
    throw new Error('AI_MODE=mock não é permitido em produção');
  }
  return mode;
}
