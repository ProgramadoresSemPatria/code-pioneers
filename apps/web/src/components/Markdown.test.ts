import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown } from './Markdown';

const render = (source: string) => renderToStaticMarkup(createElement(Markdown, { source }));

describe('Markdown blocos de código', () => {
  it('<pre> recebe foco pelo teclado (rola na horizontal; axe scrollable-region-focusable)', () => {
    const html = render('```ts\nconst x = 1;\n```');
    expect(html).toMatch(/<pre tabindex="0"[^>]*><code class="language-ts">/);
  });
});

describe('Markdown links', () => {
  it('link javascript: vira texto, sem <a>', () => {
    const html = render('[clique](javascript:alert(1))');
    expect(html).not.toContain('<a');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<span>clique</span>');
  });

  it('link https abre em nova aba com rel seguro', () => {
    const html = render('[doc](https://exemplo.com/x)');
    expect(html).toContain('href="https://exemplo.com/x"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });
});
