import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { comprehensionResultSchema } from '@cp/shared/ai-schemas/comprehension';
import { interviewQuestionSchema, interviewScoreSchema } from '@cp/shared/ai-schemas/interview';
import { practicalReviewSchema } from '@cp/shared/ai-schemas/practical';
import { generatedQuestionsSchema } from '@cp/shared/ai-schemas/questions';
import { AI_EFFORT, AiConfigError, AiOutputError, AiRefusalError, AiService, type AiTask } from './ai.service';

const input = { submission: 'minha explicação' };
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('AiService (mock)', () => {
  const ai = new AiService({ mode: 'mock', model: 'm' });

  const cases: [AiTask, z.ZodType][] = [
    ['comprehension', comprehensionResultSchema],
    ['practical-review', practicalReviewSchema],
    ['interview-question', interviewQuestionSchema],
    ['interview-score', interviewScoreSchema],
    ['question-gen', generatedQuestionsSchema],
  ];

  it.each(cases)('%s: devolve a fixture validada', async (task, schema) => {
    const r = await ai.run(task, input, schema);
    expect(schema.safeParse(r.data).success).toBe(true);
    expect(r.model).toBe('mock');
    expect(r.rubricVersion).toBe(`${task}.v1`);
  });

  it('a fixture do prático tem a rubrica 5/4/4/3/4 (soma 20 => nota 24)', async () => {
    const r = await ai.run('practical-review', input, practicalReviewSchema);
    expect(r.data.rubric).toEqual({
      architecture: 5,
      security: 4,
      codeQuality: 4,
      tests: 3,
      readme: 4,
    });
    const sum = Object.values(r.data.rubric).reduce((a, b) => a + b, 0);
    expect((sum / 25) * 30).toBe(24);
  });

  it('a fixture de question-gen tem 20 questões (8 EASY, 8 MEDIUM, 4 HARD)', async () => {
    const { data } = await ai.run('question-gen', input, generatedQuestionsSchema);
    const count = (d: string) => data.questions.filter((q) => q.difficulty === d).length;
    expect([data.questions.length, count('EASY'), count('MEDIUM'), count('HARD')]).toEqual([
      20, 8, 8, 4,
    ]);
  });

  it('fixture inválida vira AiOutputError', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cp-fixtures-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'comprehension.json'), JSON.stringify({ level: 9, feedback: 'x' }));
    const bad = new AiService({ mode: 'mock', model: 'm', fixturesDir: dir });
    await expect(bad.run('comprehension', input, comprehensionResultSchema)).rejects.toBeInstanceOf(
      AiOutputError,
    );
  });

  it('fixture ausente ou JSON quebrado vira AiOutputError', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cp-fixtures-'));
    dirs.push(dir);
    const svc = new AiService({ mode: 'mock', model: 'm', fixturesDir: dir });
    await expect(svc.run('comprehension', input, comprehensionResultSchema)).rejects.toBeInstanceOf(
      AiOutputError,
    );
    writeFileSync(join(dir, 'comprehension.json'), '{nao-json');
    await expect(svc.run('comprehension', input, comprehensionResultSchema)).rejects.toBeInstanceOf(
      AiOutputError,
    );
  });
});

describe('AiService (tarefa e esforço)', () => {
  it('task desconhecida (ou herdada do Object) vira AiOutputError', async () => {
    const svc = new AiService({ mode: 'mock', model: 'm' });
    for (const t of ['../x', '__proto__', 'constructor']) {
      await expect(svc.run(t as AiTask, input, comprehensionResultSchema)).rejects.toBeInstanceOf(
        AiOutputError,
      );
    }
  });

  it('AiRefusalError é um AiOutputError e não um AiConfigError', () => {
    const err = new AiRefusalError('x');
    expect(err).toBeInstanceOf(AiOutputError);
    expect(err).not.toBeInstanceOf(AiConfigError);
  });

  it('AI_EFFORT por tarefa', () => {
    expect(AI_EFFORT).toEqual({
      comprehension: 'low',
      'interview-question': 'medium',
      'interview-score': 'medium',
      'practical-review': 'high',
      'question-gen': 'high',
    });
  });
});

describe('AiConfigError (erro de configuração, não adianta tentar de novo)', () => {
  it('é um AiOutputError', () => {
    expect(new AiConfigError('x')).toBeInstanceOf(AiOutputError);
    expect(new AiConfigError('x').name).toBe('AiConfigError');
  });

  it('task desconhecida, fixture ausente e JSON quebrado viram AiConfigError', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cp-fixtures-'));
    try {
      const svc = new AiService({ mode: 'mock', model: 'm', fixturesDir: dir });
      await expect(svc.run('nada' as AiTask, input, comprehensionResultSchema)).rejects.toBeInstanceOf(
        AiConfigError,
      );
      await expect(svc.run('comprehension', input, comprehensionResultSchema)).rejects.toBeInstanceOf(
        AiConfigError,
      );
      writeFileSync(join(dir, 'comprehension.json'), '{nao-json');
      await expect(svc.run('comprehension', input, comprehensionResultSchema)).rejects.toBeInstanceOf(
        AiConfigError,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('fixture fora do schema continua AiOutputError comum (tenta de novo)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cp-fixtures-'));
    try {
      writeFileSync(join(dir, 'comprehension.json'), JSON.stringify({ level: 9, feedback: 'x' }));
      const svc = new AiService({ mode: 'mock', model: 'm', fixturesDir: dir });
      const err = await svc.run('comprehension', input, comprehensionResultSchema).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(AiOutputError);
      expect(err).not.toBeInstanceOf(AiConfigError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('live: prompt ausente e variável de template ausente viram AiConfigError', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cp-prompts-'));
    try {
      const svc = new AiService({ mode: 'live', model: 'm', promptsDir: dir });
      await expect(svc.run('comprehension', input, comprehensionResultSchema)).rejects.toBeInstanceOf(
        AiConfigError,
      );
      writeFileSync(join(dir, 'comprehension.v1.md'), 'Aula: {{lessonTitle}}');
      await expect(svc.run('comprehension', input, comprehensionResultSchema)).rejects.toBeInstanceOf(
        AiConfigError,
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
