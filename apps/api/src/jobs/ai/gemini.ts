import {
  type GenerateContentParameters,
  type GenerateContentResponse,
  GoogleGenAI,
  type HttpRetryOptions,
} from '@google/genai';
import { z } from 'zod';

/** O mínimo do `GoogleGenAI` que o `AiService` usa (facilita o cliente falso nos testes). */
export interface GeminiClient {
  models: {
    generateContent(params: GenerateContentParameters): Promise<GenerateContentResponse>;
  };
}

/**
 * Novas tentativas do próprio SDK (por padrão ele não repete). O free tier limita requisições
 * por minuto: com esperas de 5, 10, 20 e 40 s (com jitter), um 429 tem tempo de virar o minuto
 * dentro de uma única tentativa da fila, sem queimar as 3 do BullMQ em segundos.
 * Erros 4xx de cliente (chave inválida, schema recusado) não entram: repetir não resolve.
 */
export const GEMINI_RETRY_OPTIONS = {
  attempts: 5,
  initialDelay: 5,
  maxDelay: 60,
  expBase: 2,
  httpStatusCodes: [408, 429, 500, 502, 503, 504],
} as const satisfies HttpRetryOptions;

/** Cliente real do Gemini, com as novas tentativas acima. */
export function createGeminiClient(apiKey: string | undefined): GeminiClient {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      retryOptions: {
        ...GEMINI_RETRY_OPTIONS,
        httpStatusCodes: [...GEMINI_RETRY_OPTIONS.httpStatusCodes],
      },
    },
  });
}

/** Esforço da tarefa (`AI_EFFORT`) → `thinkingLevel` do Gemini. */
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
