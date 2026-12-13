import type { GenerateContentParameters, GenerateContentResponse } from '@google/genai';
import { z } from 'zod';

/** O mínimo do `GoogleGenAI` que o `AiService` usa (facilita o cliente falso nos testes). */
export interface GeminiClient {
  models: {
    generateContent(params: GenerateContentParameters): Promise<GenerateContentResponse>;
  };
}

/** Esforço da tarefa → `thinkingLevel` do Gemini (equivalente ao `effort` do Claude). */
export const GEMINI_THINKING_LEVEL = {
  low: 'LOW',
  medium: 'MEDIUM',
  high: 'HIGH',
} as const;

/** `finishReason` que significam bloqueio pelo filtro do modelo: repetir só repete a recusa. */
const REFUSAL_REASONS = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII']);

/**
 * Converte o schema Zod de saída em JSON Schema para `responseJsonSchema`.
 * Sem `$schema` (o Gemini só aceita um subconjunto); refinamentos que o JSON Schema não expressa
 * ficam de fora aqui, mas a saída ainda passa por `schema.safeParse` no `AiService`.
 */
export function toGeminiJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { io: 'output', unrepresentable: 'any' }) as Record<
    string,
    unknown
  >;
  delete json.$schema;
  return json;
}

export interface NormalizedOutput {
  stopReason: 'end' | 'max_tokens' | 'refusal' | 'other';
  /** motivo original do provedor, só para a mensagem de erro */
  rawReason?: string;
  model?: string;
  /** texto JSON devolvido pelo modelo (ainda não parseado) */
  text?: string;
}

/** Normaliza a resposta do Gemini para o formato que o `AiService` trata. */
export function normalizeGeminiResponse(response: GenerateContentResponse): NormalizedOutput {
  const blockReason = response.promptFeedback?.blockReason;
  const finishReason = response.candidates?.[0]?.finishReason as string | undefined;
  const base = { model: response.modelVersion, text: response.text };

  if (blockReason) return { ...base, stopReason: 'refusal', rawReason: String(blockReason) };
  if (finishReason && REFUSAL_REASONS.has(finishReason)) {
    return { ...base, stopReason: 'refusal', rawReason: finishReason };
  }
  if (finishReason === 'MAX_TOKENS') return { ...base, stopReason: 'max_tokens' };
  if (finishReason && finishReason !== 'STOP') {
    return { ...base, stopReason: 'other', rawReason: finishReason };
  }
  return { ...base, stopReason: 'end' };
}
