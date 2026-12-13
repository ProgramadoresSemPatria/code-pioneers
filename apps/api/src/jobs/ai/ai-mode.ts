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

/**
 * Modelo da IA. `live` exige `AI_MODEL` (sem valor padrão: o erro aparece no boot, não em produção
 * na primeira chamada); `mock` não chama modelo nenhum e usa `'mock'`.
 */
export function resolveAiModel(env: { AI_MODE?: string; AI_MODEL?: string; NODE_ENV?: string }): string {
  const mode = resolveAiMode(env);
  if (mode === 'mock') return 'mock';
  const model = env.AI_MODEL?.trim();
  if (!model) throw new Error('AI_MODEL é obrigatório quando AI_MODE=live');
  return model;
}

export type AiProvider = 'anthropic' | 'gemini';

/**
 * Provedor do modo live (ADR 0027). Ausente ou vazio usa `gemini` (free tier do Google AI Studio);
 * qualquer outro valor lança no boot, para não cair em um provedor sem chave configurada.
 */
export function resolveAiProvider(env: { AI_PROVIDER?: string }): AiProvider {
  const provider = env.AI_PROVIDER?.trim();
  if (!provider) return 'gemini';
  if (provider !== 'anthropic' && provider !== 'gemini') {
    throw new Error('AI_PROVIDER deve ser anthropic ou gemini');
  }
  return provider;
}
