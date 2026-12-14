import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Alert } from './Alert';
import { AuthTabs } from './AuthTabs';
import { Button } from './Button';
import { Field } from './Field';
import { Reveal } from './Reveal';
import { Streaks } from './Streaks';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe('Button', () => {
  it('primary por padrão, type="button" e sem aria-busy', () => {
    const out = html(h(Button, null, 'Entrar'));
    expect(out).toContain('cp-btn-primary');
    expect(out).toContain('type="button"');
    expect(out).not.toContain('aria-busy');
    expect(out).not.toContain('disabled');
  });

  it('loading ⇒ disabled + aria-busy', () => {
    const out = html(h(Button, { loading: true, type: 'submit' }, 'Criar conta'));
    expect(out).toContain('aria-busy="true"');
    expect(out).toMatch(/disabled=""/);
    expect(out).toContain('type="submit"');
  });

  it('ghost não tem seta', () => {
    const out = html(h(Button, { variant: 'ghost' }, 'Voltar'));
    expect(out).toContain('cp-btn-ghost');
    expect(out).not.toContain('cp-btn-arrow');
  });
});

describe('Field', () => {
  it('liga label ao input e não marca inválido sem erro', () => {
    const out = html(h(Field, { id: 'email', label: 'E-mail', type: 'email' }));
    expect(out).toContain('for="email"');
    expect(out).toContain('id="email"');
    expect(out).not.toContain('aria-invalid');
    expect(out).not.toContain('aria-describedby');
  });

  it('dica e erro via aria-describedby; aria-invalid com erro', () => {
    const out = html(
      h(Field, {
        id: 'senha',
        label: 'Senha',
        hint: 'Pelo menos 8 caracteres.',
        error: 'A senha precisa de pelo menos 8 caracteres.',
      }),
    );
    expect(out).toContain('aria-describedby="senha-hint senha-error"');
    expect(out).toContain('aria-invalid="true"');
    expect(out).toContain('id="senha-hint"');
    expect(out).toContain('id="senha-error"');
  });
});

describe('Alert', () => {
  it('role="alert" e tom', () => {
    const out = html(h(Alert, { tone: 'danger', children: 'Este e-mail já tem conta.' }));
    expect(out).toContain('role="alert"');
    expect(out).toContain('data-tone="danger"');
    expect(out).toContain('Este e-mail já tem conta.');
  });
});

describe('AuthTabs', () => {
  it('nav com 2 links e aria-current na aba ativa', () => {
    const out = html(h(AuthTabs, { active: 'cadastro' }));
    expect(out).toMatch(/^<nav/);
    expect(out.match(/<a /g)).toHaveLength(2);
    expect(out).toMatch(/<a[^>]*aria-current="page"[^>]*href="\/cadastro"|<a[^>]*href="\/cadastro"[^>]*aria-current="page"/);
    expect(out).toContain('data-active="cadastro"');
  });
});

describe('Reveal', () => {
  it('renderiza a tag pedida com --i', () => {
    const out = html(h(Reveal, { i: 2, as: 'h1', children: 'Oi' }));
    expect(out).toMatch(/^<h1 class="cp-reveal" style="--i:2"/);
  });
});

describe('Streaks', () => {
  it('é decorativo (aria-hidden)', () => {
    expect(html(h(Streaks))).toContain('aria-hidden="true"');
  });
});
