import { describe, expect, it } from 'vitest';
import { stripSection } from './strip-section';

const T = 'Foco da entrevista';

describe('stripSection', () => {
  it('remove a seção no meio, até o próximo cabeçalho de mesmo nível', () => {
    const md = '# R\n\n## A\num\n\n## Foco da entrevista\nsegredo\n### sub\nmais segredo\n\n## B\ndois\n';
    const out = stripSection(md, T);
    expect(out).not.toContain('segredo');
    expect(out).not.toContain('sub');
    expect(out).toContain('## A\num');
    expect(out).toContain('## B\ndois');
  });

  it('remove a seção no fim do arquivo', () => {
    const out = stripSection('## A\num\n\n## Foco da entrevista\nsegredo\n', T);
    expect(out).toBe('## A\num\n\n');
    expect(out).not.toContain('segredo');
  });

  it('para num cabeçalho de nível superior', () => {
    const out = stripSection('## Foco da entrevista\nsegredo\n# Outro\nfica\n', T);
    expect(out).toBe('# Outro\nfica\n');
  });

  it('sem a seção devolve o texto igual', () => {
    const md = '## A\num\n';
    expect(stripSection(md, T)).toBe(md);
  });

  it('ignora caixa e espaços no título', () => {
    const out = stripSection('## A\num\n##   FOCO  da   Entrevista  \nsegredo\n## B\nok\n', T);
    expect(out).not.toContain('segredo');
    expect(out).toContain('## B\nok');
  });

  it('não corta título parecido', () => {
    const md = '## Foco da entrevista extra\nfica\n';
    expect(stripSection(md, T)).toBe(md);
  });

  it('aceita fim de linha CRLF', () => {
    const out = stripSection('## A\r\num\r\n## Foco da entrevista\r\nsegredo\r\n', T);
    expect(out).toBe('## A\r\num\r\n');
  });

  it('cerca ``` dentro da seção cortada não encerra o corte', () => {
    const md = '## A\num\n\n## Foco da entrevista\nsegredo 1\n```sh\n# comentário\n## Falso\n```\nsegredo 2\n\n## B\nok\n';
    const out = stripSection(md, T);
    expect(out).not.toContain('segredo');
    expect(out).not.toContain('comentário');
    expect(out).toBe('## A\num\n\n## B\nok\n');
  });

  it('título dentro de bloco de código de outra seção não é cortado', () => {
    const md = '## A\n```md\n## Foco da entrevista\nexemplo\n```\nfim\n';
    expect(stripSection(md, T)).toBe(md);
  });

  it('cerca ~~~ e cerca mais longa só fecha com o mesmo caractere e comprimento mínimo', () => {
    const md = '## Foco da entrevista\n~~~\n# x\n```\n# y\n~~~\nsegredo\n## B\nok\n';
    expect(stripSection(md, T)).toBe('## B\nok\n');
    const md2 = '## Foco da entrevista\n````\n```\n# x\n````\nsegredo\n## B\nok\n';
    expect(stripSection(md2, T)).toBe('## B\nok\n');
  });
});
