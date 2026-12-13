import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { GoogleGenAI, type ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import type { AiProvider } from './ai-mode';
import {
  GEMINI_THINKING_LEVEL,
  type GeminiClient,
  normalizeGeminiResponse,
  toGeminiJsonSchema,
} from './gemini';
import { wrapSubmission } from './wrap';

export type AiTask =
  | 'comprehension'
  | 'practical-review'
  | 'interview-question'
  | 'interview-score'
  | 'question-gen';

export const AI_EFFORT: Record<AiTask, 'low' | 'medium' | 'high'> = {
  comprehension: 'low',
  'interview-question': 'medium',
  'interview-score': 'medium',
  'practical-review': 'high',
  'question-gen': 'high',
};

const FALLBACK_BETA = 'server-side-fallback-2026-07-01' as const;

const MAX_TOKENS: Record<AiTask, number> = {
  comprehension: 16384,
  'interview-question': 16384,
  'interview-score': 16384,
  'practical-review': 16384,
  'question-gen': 16384,
};

/** Saída da IA ausente, recusada ou fora do schema. O job decide se tenta de novo. */
export class AiOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiOutputError';
  }
}

/**
 * Erro de configuração (tarefa, prompt, variável de template ou fixture): tentar de novo não adianta.
 * Continua sendo um `AiOutputError`; o worker o converte em `UnrecoverableError` do BullMQ.
 */
export class AiConfigError extends AiOutputError {
  constructor(message: string) {
    super(message);
    this.name = 'AiConfigError';
  }
}

/**
 * Recusa do modelo (`stop_reason: refusal`): repetir o mesmo conteúdo só paga de novo pela mesma recusa.
 * Continua sendo um `AiOutputError`; o worker o converte em `UnrecoverableError` do BullMQ.
 */
export class AiRefusalError extends AiOutputError {
  constructor(message: string) {
    super(message);
    this.name = 'AiRefusalError';
  }
}

export interface AiServiceOptions {
  mode: 'live' | 'mock';
  model: string;
  /** provedor do modo live (ADR 0027); o padrão aqui é `anthropic`, o boot lê `AI_PROVIDER` */
  provider?: AiProvider;
  /** só no modo live com `anthropic` (T10) */
  client?: Anthropic;
  /** só no modo live com `gemini`; sem ele, cria um `GoogleGenAI` com `GEMINI_API_KEY` */
  geminiClient?: GeminiClient;
  /** pasta das fixtures do modo mock; o padrão é `fixtures/` ao lado deste arquivo */
  fixturesDir?: string;
  /** pasta dos prompts versionados do modo live; o padrão é `prompts/` ao lado deste arquivo */
  promptsDir?: string;
}

export interface AiInput {
  system?: Record<string, string>;
  submission: string;
}

export interface AiResult<T> {
  data: T;
  model: string;
  rubricVersion: string;
}

/**
 * Executa tarefas de IA em modo mock (fixtures) ou live (Anthropic ou Gemini, com saída estruturada).
 */
export class AiService {
  private readonly fixturesDir: string;
  private readonly promptsDir: string;
  private client?: Anthropic;
  private geminiClient?: GeminiClient;

  constructor(private readonly options: AiServiceOptions) {
    this.fixturesDir = options.fixturesDir ?? join(__dirname, 'fixtures');
    this.promptsDir = options.promptsDir ?? join(__dirname, 'prompts');
    this.client = options.client;
    this.geminiClient = options.geminiClient;
  }

  /** Modelo efetivo configurado (`'mock'` em modo mock; `AI_MODEL` em modo live). */
  get model(): string {
    return this.options.mode === 'mock' ? 'mock' : this.options.model;
  }

  async run<T>(task: AiTask, input: AiInput, schema: z.ZodType<T>): Promise<AiResult<T>> {
    if (!Object.hasOwn(AI_EFFORT, task)) throw new AiConfigError('tarefa de IA desconhecida');
    const rubricVersion = `${task}.v1`;
    if (this.options.mode === 'live') {
      return this.options.provider === 'gemini'
        ? this.runGemini(task, input, schema, rubricVersion)
        : this.runLive(task, input, schema, rubricVersion);
    }
    const raw = await this.readFixture(task);
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new AiOutputError(`fixture "${task}" fora do schema: ${parsed.error.message}`);
    }
    return { data: parsed.data, model: 'mock', rubricVersion };
  }

  private getClient(): Anthropic {
    this.client ??= new Anthropic();
    return this.client;
  }

  private getGeminiClient(): GeminiClient {
    this.geminiClient ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    return this.geminiClient;
  }

  private async runGemini<T>(
    task: AiTask,
    input: AiInput,
    schema: z.ZodType<T>,
    rubricVersion: string,
  ): Promise<AiResult<T>> {
    const systemInstruction = await this.loadPrompt(task, input.system);
    const response = await this.getGeminiClient().models.generateContent({
      model: this.options.model,
      contents: wrapSubmission(input.submission),
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseJsonSchema: toGeminiJsonSchema(schema),
        maxOutputTokens: MAX_TOKENS[task],
        thinkingConfig: { thinkingLevel: GEMINI_THINKING_LEVEL[AI_EFFORT[task]] as ThinkingLevel },
      },
    });

    const out = normalizeGeminiResponse(response);
    if (out.stopReason === 'refusal') {
      throw new AiRefusalError(`resposta da IA recusada (${out.rawReason}) na tarefa "${task}"`);
    }
    if (out.stopReason === 'max_tokens') {
      throw new AiOutputError(
        `resposta da IA truncada por limite de tokens (max_tokens) na tarefa "${task}"`,
      );
    }
    if (out.stopReason === 'other') {
      throw new AiOutputError(`resposta da IA interrompida (${out.rawReason}) na tarefa "${task}"`);
    }
    if (!out.text) {
      throw new AiOutputError(`saída estruturada ausente na tarefa "${task}"`);
    }

    let raw: unknown;
    try {
      raw = JSON.parse(out.text);
    } catch {
      throw new AiOutputError(`saída da IA "${task}" não é JSON válido`);
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new AiOutputError(`saída da IA "${task}" fora do schema: ${parsed.error.message}`);
    }
    return { data: parsed.data, model: out.model ?? this.options.model, rubricVersion };
  }

  private async runLive<T>(
    task: AiTask,
    input: AiInput,
    schema: z.ZodType<T>,
    rubricVersion: string,
  ): Promise<AiResult<T>> {
    const system = await this.loadPrompt(task, input.system);
    const client = this.getClient();

    let response: { stop_reason?: string | null; model?: string; parsed_output?: unknown };
    try {
      response = await client.beta.messages.parse({
        model: this.options.model,
        max_tokens: MAX_TOKENS[task],
        betas: [FALLBACK_BETA],
        system,
        messages: [{ role: 'user', content: wrapSubmission(input.submission) }],
        thinking: { type: 'adaptive' },
        fallbacks: 'default',
        output_config: {
          effort: AI_EFFORT[task],
          format: betaZodOutputFormat(schema),
        },
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        throw new AiOutputError(`saída da IA "${task}" fora do schema: ${err.message}`);
      }
      throw err;
    }

    if (response.stop_reason === 'refusal') {
      throw new AiRefusalError(`resposta da IA recusada (refusal) na tarefa "${task}"`);
    }

    if (response.stop_reason === 'max_tokens') {
      throw new AiOutputError(
        `resposta da IA truncada por limite de tokens (max_tokens) na tarefa "${task}"`,
      );
    }

    if (response.parsed_output === null || response.parsed_output === undefined) {
      throw new AiOutputError(`saída estruturada ausente na tarefa "${task}"`);
    }

    const parsed = schema.safeParse(response.parsed_output);
    if (!parsed.success) {
      throw new AiOutputError(`saída da IA "${task}" fora do schema: ${parsed.error.message}`);
    }

    return {
      data: parsed.data,
      model: response.model ?? this.options.model,
      rubricVersion,
    };
  }

  private async loadPrompt(task: AiTask, vars?: Record<string, string>): Promise<string> {
    let template: string;
    try {
      template = await readFile(join(this.promptsDir, `${task}.v1.md`), 'utf8');
    } catch {
      throw new AiConfigError(`prompt "${task}.v1.md" não encontrado`);
    }
    const safeVars = vars ?? {};
    return template.replace(/\{\{(\w+)}}/g, (_, key: string) => {
      if (!Object.hasOwn(safeVars, key)) {
        throw new AiConfigError(`variável de template ausente no prompt "${task}.v1.md": ${key}`);
      }
      return safeVars[key]!;
    });
  }

  private async readFixture(task: AiTask): Promise<unknown> {
    let text: string;
    try {
      text = await readFile(join(this.fixturesDir, `${task}.json`), 'utf8');
    } catch {
      throw new AiConfigError(`fixture "${task}" não encontrada`);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new AiConfigError(`fixture "${task}" não é JSON válido`);
    }
  }
}
