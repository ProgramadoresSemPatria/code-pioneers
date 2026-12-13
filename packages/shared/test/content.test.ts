import { describe, expect, it } from 'vitest';
import {
  CHALLENGE_SECTIONS,
  LESSON_SECTIONS,
  RUBRIC_SECTIONS,
  difficultySchema,
  lessonSection,
  lessonSummary,
  missingSections,
  questionFileSchema,
  trailManifestSchema,
} from '../src/content.ts';

const lesson = (n: number) => ({
  key: `fund-${n}`,
  title: `Aula ${n}`,
  type: 'TEXT' as const,
  durationSec: 600,
  file: `aulas/fund-${n}.md`,
});
const mod = (key: string, position: number, extra: object = {}) => ({
  key,
  title: key,
  position,
  lessons: [lesson(1), lesson(2), lesson(3)],
  ...extra,
});
const manifest = () => ({
  slug: 'data-engineer',
  name: 'Data Engineer',
  description: 'Trilha de dados',
  modules: [mod('fundamentos', 1), mod('nivel-1', 2, { unlockMinScore: 3 })],
});

describe('constantes de seções', () => {
  it('têm os títulos do plano', () => {
    expect(LESSON_SECTIONS).toHaveLength(6);
    expect(CHALLENGE_SECTIONS).toHaveLength(5);
    expect(RUBRIC_SECTIONS).toContain('Foco da entrevista');
    expect(difficultySchema.options).toEqual(['EASY', 'MEDIUM', 'HARD']);
  });
});

describe('missingSections', () => {
  it('lista as 5 seções que faltam', () => {
    expect(missingSections('## Objetivo\nTexto', LESSON_SECTIONS)).toEqual([
      'Explicação',
      'Exemplo',
      'Armadilhas comuns',
      'Explique com suas palavras',
      'Resumo para a IA',
    ]);
  });

  it('não lista nada quando todas existem', () => {
    const md = LESSON_SECTIONS.map((s) => `## ${s}\nx`).join('\n\n');
    expect(missingSections(md, LESSON_SECTIONS)).toEqual([]);
  });

  it('ignora títulos dentro de bloco de código e de outro nível', () => {
    const md = '### Objetivo\n```md\n## Exemplo\n```\n';
    expect(missingSections(md, ['Objetivo', 'Exemplo'])).toEqual(['Objetivo', 'Exemplo']);
  });
});

describe('lessonSummary', () => {
  it('extrai só a seção "Resumo para a IA"', () => {
    const md = '## Objetivo\nA\n\n## Resumo para a IA\nLinha 1\nLinha 2\n\n## Outra\nB';
    expect(lessonSummary(md)).toBe('Linha 1\nLinha 2');
  });

  it('vai até o fim quando é a última seção e devolve vazio se não existe', () => {
    expect(lessonSummary('## Resumo para a IA\nFim\n')).toBe('Fim');
    expect(lessonSummary('## Objetivo\nA')).toBe('');
  });
});

describe('lessonSection', () => {
  const md = '## Objetivo\nA\n\n## Explique com suas palavras\nPergunta 1\nPergunta 2\n\n## Resumo para a IA\nR';

  it('devolve o conteúdo da seção pedida, sem as vizinhas', () => {
    expect(lessonSection(md, 'Explique com suas palavras')).toBe('Pergunta 1\nPergunta 2');
    expect(lessonSection(md, 'Objetivo')).toBe('A');
  });

  it('devolve vazio se a seção não existe e ignora cabeçalhos dentro de cercas', () => {
    expect(lessonSection(md, 'Inexistente')).toBe('');
    expect(lessonSection('## A\n```\n## B\nx\n```\n', 'B')).toBe('');
  });
});

describe('trailManifestSchema', () => {
  it('aceita 2 módulos de 3 aulas', () => {
    expect(trailManifestSchema.safeParse(manifest()).success).toBe(true);
  });

  it('recusa 3 módulos', () => {
    const m = manifest();
    m.modules.push(mod('nivel-2', 3));
    expect(trailManifestSchema.safeParse(m).success).toBe(false);
  });

  it('recusa módulo com 2 aulas, slug desconhecido e arquivo fora de aulas/', () => {
    const a = manifest();
    a.modules[0]!.lessons.pop();
    expect(trailManifestSchema.safeParse(a).success).toBe(false);
    expect(trailManifestSchema.safeParse({ ...manifest(), slug: 'outra' }).success).toBe(false);
    const c = manifest();
    c.modules[0]!.lessons[0]!.file = '../../.env';
    expect(trailManifestSchema.safeParse(c).success).toBe(false);
  });

  it('exige contentUrl em aula VIDEO e recusa campos extras', () => {
    const a = manifest();
    a.modules[0]!.lessons[0]!.type = 'VIDEO' as never;
    expect(trailManifestSchema.safeParse(a).success).toBe(false);
    expect(trailManifestSchema.safeParse({ ...manifest(), extra: 1 }).success).toBe(false);
  });
});

describe('questionFileSchema', () => {
  const q = (o: object = {}) => ({
    key: 'q1',
    moduleKey: 'fundamentos',
    difficulty: 'EASY',
    statement: 'Qual é a resposta?',
    options: ['a', 'b', 'c', 'd'],
    answer: 0,
    source: 'AI',
    reviewed: false,
    ...o,
  });

  it('aceita uma questão válida', () => {
    expect(questionFileSchema.safeParse({ questions: [q()] }).success).toBe(true);
  });

  it('recusa 3 opções, answer 4 e dificuldade inválida', () => {
    for (const bad of [{ options: ['a', 'b', 'c'] }, { answer: 4 }, { difficulty: 'X' }]) {
      expect(questionFileSchema.safeParse({ questions: [q(bad)] }).success).toBe(false);
    }
  });

  it('contentUrl só aceita https', () => {
    for (const contentUrl of ['javascript:alert(1)', 'http://youtu.be/x']) {
      const a = manifest();
      Object.assign(a.modules[0]!.lessons[0]!, { type: 'VIDEO', contentUrl });
      expect(trailManifestSchema.safeParse(a).success, contentUrl).toBe(false);
    }
    const ok = manifest();
    Object.assign(ok.modules[0]!.lessons[0]!, { type: 'VIDEO', contentUrl: 'https://youtu.be/x' });
    expect(trailManifestSchema.safeParse(ok).success).toBe(true);
  });
});
