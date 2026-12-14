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

/**
 * Chave do Gemini (ADR 0027). `live` exige `GEMINI_API_KEY`: sem ela o processo `jobs` não sobe,
 * em vez de falhar só no primeiro job (gastando as tentativas da fila). `mock` não usa chave.
 */
export function resolveGeminiApiKey(env: {
  AI_MODE?: string;
  GEMINI_API_KEY?: string;
  NODE_ENV?: string;
}): string | undefined {
  if (resolveAiMode(env) === 'mock') return undefined;
  const key = env.GEMINI_API_KEY?.trim();
  if (!key) throw new Error('GEMINI_API_KEY é obrigatória quando AI_MODE=live');
  return key;
}
