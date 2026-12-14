import { describe, expect, it } from 'vitest';
import {
  CHALLENGE_SECTIONS,
  LESSON_SECTIONS,
  RUBRIC_SECTIONS,
  VIDEO_GUIDE_SECTIONS,
  difficultySchema,
  lessonSection,
  lessonSummary,
  missingSections,
  findSetextHeadings,
  questionFileSchema,
  stripSection,
  tokenizeMarkdown,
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

describe('parser único de seções (issue #29)', () => {
  const T = 'Resumo para a IA';
  const nonBlank = (text: string): string[] => text.split('\n').filter((l) => l.trim() !== '');
  /** O que a view corta tem de ser exatamente o que a IA recebe (mais o próprio cabeçalho). */
  const expectCutEqualsAi = (md: string) => {
    const view = nonBlank(stripSection(md, T));
    const cut = nonBlank(md).filter((l) => !view.includes(l));
    expect(cut).toEqual([`## ${T}`, ...nonBlank(lessonSection(md, T))]);
  };

  it('tokenizeMarkdown marca linhas de cerca e só acha cabeçalho fora delas', () => {
    const lines = tokenizeMarkdown('## A\n```\n## B\n```\n### C\n');
    expect(lines.map((l) => l.fenced)).toEqual([false, true, true, true, false]);
    expect(lines.map((l) => l.heading?.title ?? null)).toEqual(['A', null, null, null, 'C']);
    expect(lines.map((l) => l.heading?.level ?? null)).toEqual([2, null, null, null, 3]);
  });

  it('cerca ``` não é fechada por ~~~: o cabeçalho "falso" continua dentro do código e da seção', () => {
    const md = '## Objetivo\nA\n\n## Resumo para a IA\nS1\n```\nC1\n~~~\n## Falso\nS2\n```\nS3\n\n## Depois\nD\n';
    expect(lessonSection(md, T)).toBe('S1\n```\nC1\n~~~\n## Falso\nS2\n```\nS3');
    expect(lessonSection(md, 'Falso')).toBe('');
    expectCutEqualsAi(md);
    expect(stripSection(md, T)).toContain('## Depois\nD');
  });

  it('cerca de 4 crases não é fechada por 3', () => {
    const md = '## Resumo para a IA\nS1\n````\n```\n## Falso\nS2\n````\nS3\n## Depois\nD\n';
    expect(lessonSection(md, T)).toBe('S1\n````\n```\n## Falso\nS2\n````\nS3');
    expectCutEqualsAi(md);
  });

  it('linha de fechamento com texto não fecha a cerca', () => {
    const md = '## Resumo para a IA\nS1\n```js\nC\n``` ainda\n## Falso\nS2\n```\nS3\n## Depois\nD\n';
    expect(lessonSection(md, T)).toBe('S1\n```js\nC\n``` ainda\n## Falso\nS2\n```\nS3');
    expectCutEqualsAi(md);
  });

  it('crase na info string não abre cerca', () => {
    const md = '## Resumo para a IA\nS1\n``` a`b\n## Depois\nD\n';
    expect(lessonSection(md, T)).toBe('S1\n``` a`b');
    expect(stripSection(md, T)).toBe('## Depois\nD\n');
  });

  it('cabeçalho de resumo dentro de cerca de outra seção não vira seção nem é cortado', () => {
    const md = '## Objetivo\n```\n## Resumo para a IA\nNAO_E_SECAO\n```\nfim\n';
    expect(lessonSummary(md)).toBe('');
    expect(stripSection(md, T)).toBe(md);
  });

  it('cabeçalho de nível 1 encerra a seção nas duas visões', () => {
    const md = '## Resumo para a IA\nS1\n# Outro\nfica\n';
    expect(lessonSection(md, T)).toBe('S1');
    expect(stripSection(md, T)).toBe('# Outro\nfica\n');
    expectCutEqualsAi(md);
  });

  it('subcabeçalhos ### ficam dentro da seção nas duas visões', () => {
    const md = '## Resumo para a IA\nS1\n### Sub\nS2\n## Depois\nD\n';
    expect(lessonSection(md, T)).toBe('S1\n### Sub\nS2');
    expectCutEqualsAi(md);
  });

  it('CRLF: mesma divisão das seções', () => {
    const md = '## Resumo para a IA\r\nS1\r\n## Depois\r\nD\r\n';
    expect(lessonSection(md, T)).toBe('S1');
    expect(stripSection(md, T)).toBe('## Depois\r\nD\r\n');
  });
});

describe('cabeçalho ATX com recuo (CommonMark: 0 a 3 espaços)', () => {
  const T = 'Resumo para a IA';
  it('" ## Resumo para a IA" (1 a 3 espaços) é seção: sai da view e vai para a IA', () => {
    for (const indent of [' ', '  ', '   ']) {
      const md = `## Objetivo\nO\n${indent}## Resumo para a IA\nSEGREDO_PARA_IA\n## Depois\nD\n`;
      expect(lessonSection(md, T)).toBe('SEGREDO_PARA_IA');
      expect(lessonSummary(md)).toBe('SEGREDO_PARA_IA');
      const view = stripSection(md, T);
      expect(view).not.toContain('SEGREDO_PARA_IA');
      expect(view).toBe('## Objetivo\nO\n## Depois\nD\n');
    }
  });

  it('com 4 espaços é bloco de código recuado, não cabeçalho', () => {
    const md = '## Objetivo\n    ## Resumo para a IA\nfica\n';
    expect(lessonSummary(md)).toBe('');
    expect(stripSection(md, T)).toBe(md);
    expect(tokenizeMarkdown('    ## X')[0]!.heading).toBeNull();
  });

  it('recuo também encerra a seção anterior e o título sai sem os espaços', () => {
    const md = '## Resumo para a IA\nS\n  ## Depois\nD\n';
    expect(lessonSection(md, T)).toBe('S');
    expect(tokenizeMarkdown('  ### Sub')[0]!.heading).toEqual({ level: 3, title: 'Sub' });
  });
});

describe('findSetextHeadings', () => {
  it('acha linha seguida de === ou --- fora de cerca', () => {
    const md = 'Resumo para a IA\n================\ntexto\n\nOutro\n---\n';
    expect(findSetextHeadings(md)).toEqual([
      { line: 1, text: 'Resumo para a IA' },
      { line: 5, text: 'Outro' },
    ]);
  });

  it('aceita recuo de até 3 espaços e CRLF', () => {
    expect(findSetextHeadings('Titulo\r\n   ===\r\n')).toEqual([{ line: 1, text: 'Titulo' }]);
  });

  it('ignora o que está dentro de cerca', () => {
    expect(findSetextHeadings('```\nTitulo\n===\n```\n')).toEqual([]);
  });

  it('não confunde com linha horizontal depois de linha em branco, tabela, lista ou cabeçalho ATX', () => {
    expect(findSetextHeadings('texto\n\n---\nmais\n')).toEqual([]);
    expect(findSetextHeadings('| a | b |\n|---|---|\n')).toEqual([]);
    expect(findSetextHeadings('- item\n---\n')).toEqual([]);
    expect(findSetextHeadings('## Titulo\n---\n')).toEqual([]);
    expect(findSetextHeadings('> citação\n---\n')).toEqual([]);
  });
});

describe('video de apoio da aula', () => {
  const video = () => ({
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Vídeo',
    channel: 'Canal',
    durationSec: 600,
    guide: 'videos/fund-1.md',
    reviewed: false,
  });
  const withLesson = (patch: object) => {
    const m = manifest();
    m.modules[0]!.lessons[0] = { ...lesson(1), ...patch };
    return trailManifestSchema.safeParse(m).success;
  };

  it('exporta as seções do guia', () => {
    expect([...VIDEO_GUIDE_SECTIONS]).toEqual(['Sobre o vídeo', 'Relação com a aula', 'Pontos de atenção']);
  });
  it('aceita aula TEXT com video válido', () => {
    expect(withLesson({ video: video() })).toBe(true);
  });
  it('recusa URL /shorts/, host vimeo, durationSec 0, guide fugindo, campo extra e VIDEO com video', () => {
    expect(withLesson({ video: { ...video(), url: 'https://www.youtube.com/shorts/dQw4w9WgXcQ' } })).toBe(false);
    expect(withLesson({ video: { ...video(), url: 'https://vimeo.com/123456' } })).toBe(false);
    expect(withLesson({ video: { ...video(), durationSec: 0 } })).toBe(false);
    expect(withLesson({ video: { ...video(), guide: 'videos/../desafio.md' } })).toBe(false);
    expect(withLesson({ video: { ...video(), extra: 1 } })).toBe(false);
    expect(
      withLesson({ type: 'VIDEO', contentUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', video: video() }),
    ).toBe(false);
  });
});
