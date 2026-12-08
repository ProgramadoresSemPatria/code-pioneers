import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import type { z } from 'zod';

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

/** Saída da IA ausente, recusada ou fora do schema. O job decide se tenta de novo. */
export class AiOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiOutputError';
  }
}

export interface AiServiceOptions {
  mode: 'live' | 'mock';
  model: string;
  /** só no modo live (T10) */
  client?: Anthropic;
  /** pasta das fixtures do modo mock; o padrão é `fixtures/` ao lado deste arquivo */
  fixturesDir?: string;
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
 * Interface final da T10. Aqui só o modo mock funciona; a T10 (B) acrescenta o live
 * sem mudar a assinatura de `run`.
 */
export class AiService {
  private readonly fixturesDir: string;

  constructor(private readonly options: AiServiceOptions) {
    this.fixturesDir = options.fixturesDir ?? join(__dirname, 'fixtures');
  }

  async run<T>(task: AiTask, input: AiInput, schema: z.ZodType<T>): Promise<AiResult<T>> {
    if (!Object.hasOwn(AI_EFFORT, task)) throw new AiOutputError('tarefa de IA desconhecida');
    const rubricVersion = `${task}.v1`;
    if (this.options.mode === 'live') {
      throw new Error('modo live: T10');
    }
    // `input` só é usado pelo modo live
    void input;
    const raw = await this.readFixture(task);
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      throw new AiOutputError(`fixture "${task}" fora do schema: ${parsed.error.message}`);
    }
    return { data: parsed.data, model: 'mock', rubricVersion };
  }

  private async readFixture(task: AiTask): Promise<unknown> {
    let text: string;
    try {
      text = await readFile(join(this.fixturesDir, `${task}.json`), 'utf8');
    } catch {
      throw new AiOutputError(`fixture "${task}" não encontrada`);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new AiOutputError(`fixture "${task}" não é JSON válido`);
    }
  }
}
