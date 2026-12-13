import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Logo } from './Logo';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe('Logo', () => {
  it('default: bandeira accent e traço text, via tokens', () => {
    const out = html(h(Logo, null));
    expect(out).toContain('viewBox="0 0 64 64"');
    expect(out).toContain('fill="var(--color-accent)"');
    expect(out).toContain('stroke="var(--color-text)"');
  });

  it('light: bandeira #6d5ce8 e traço #0a0a0c', () => {
    const out = html(h(Logo, { variant: 'light' }));
    expect(out).toContain('fill="#6d5ce8"');
    expect(out).toContain('stroke="#0a0a0c"');
  });

  it('mono: tudo em currentColor', () => {
    const out = html(h(Logo, { variant: 'mono' }));
    expect(out).toContain('fill="currentColor"');
    expect(out).toContain('stroke="currentColor"');
    expect(out).not.toContain('var(--color-accent)');
  });

  it('app: fundo accent, bandeira text e traço accent-ink', () => {
    const out = html(h(Logo, { variant: 'app' }));
    expect(out).toContain('<rect');
    expect(out).toContain('fill="var(--color-accent)"');
    expect(out).toContain('fill="var(--color-text)"');
    expect(out).toContain('stroke="var(--color-accent-ink)"');
  });

  it('size define largura e altura', () => {
    expect(html(h(Logo, { size: 40 }))).toContain('width="40"');
  });

  it('sem title: aria-hidden e sem role', () => {
    const out = html(h(Logo, null));
    expect(out).toContain('aria-hidden="true"');
    expect(out).not.toContain('role=');
  });

  it('com title: role="img" + aria-label, sem aria-hidden', () => {
    const out = html(h(Logo, { title: 'Code Pioneers' }));
    expect(out).toContain('role="img"');
    expect(out).toContain('aria-label="Code Pioneers"');
    expect(out).not.toContain('aria-hidden');
  });
});
