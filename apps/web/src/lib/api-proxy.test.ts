import { describe, expect, it } from 'vitest';
import { apiDestination, buildApiHeaders, isApiPath, resolveApiUrl } from './api-proxy';

const api = 'https://api.exemplo.com';

describe('apiDestination', () => {
  it('/api/x vira API/x', () => {
    expect(apiDestination('/api/auth/login', '', api)).toBe(`${api}/auth/login`);
  });
  it('preserva querystring', () => {
    expect(apiDestination('/api/trails', '?a=1&b=2', api)).toBe(`${api}/trails?a=1&b=2`);
  });
  it('/.well-known/ mantém o prefixo', () => {
    expect(apiDestination('/.well-known/jwks.json', '', api)).toBe(`${api}/.well-known/jwks.json`);
  });
  it('respeita caminho base da API_URL', () => {
    expect(apiDestination('/api/x', '', 'http://a:4000/v1')).toBe('http://a:4000/v1/x');
  });
  it('/api puro vai para a raiz', () => {
    expect(apiDestination('/api', '', api)).toBe(api);
  });
  it('não é da API: null', () => {
    expect(apiDestination('/apis/x', '', api)).toBeNull();
    expect(apiDestination('/', '', api)).toBeNull();
    expect(apiDestination('/x/api/y', '', api)).toBeNull();
  });
  it.each([
    '/api/../x',
    '/api/a/../../x',
    '/api/%2e%2e/x',
    '/api/%2E%2E/x',
    '/api/a%2f..%2fx',
    '/api/a%5c..%5cx',
    '/api/%zz',
    '/.well-known/../x',
  ])('recusa traversal %s', (p) => {
    expect(apiDestination(p, '', api)).toBeNull();
  });
  it('colapsa barras duplas e ponto simples sem sair do prefixo', () => {
    expect(apiDestination('/api//a/./b', '', api)).toBe(`${api}/a/b`);
  });
});

describe('isApiPath', () => {
  it('reconhece só os prefixos exatos', () => {
    expect(isApiPath('/api/x')).toBe(true);
    expect(isApiPath('/api')).toBe(true);
    expect(isApiPath('/.well-known/x')).toBe(true);
    expect(isApiPath('/apix')).toBe(false);
    expect(isApiPath('/aulas')).toBe(false);
  });
});

describe('buildApiHeaders', () => {
  it('injeta o segredo', () => {
    const h = buildApiHeaders(new Headers({ cookie: 'a=b' }), 's3gredo');
    expect(h.get('x-proxy-auth')).toBe('s3gredo');
    expect(h.get('cookie')).toBe('a=b');
  });
  it('substitui um x-proxy-auth vindo do cliente', () => {
    const h = buildApiHeaders(new Headers({ 'x-proxy-auth': 'forjado' }), 's3gredo');
    expect(h.get('x-proxy-auth')).toBe('s3gredo');
  });
  it('sem segredo, remove o do cliente e não define nenhum', () => {
    const h = buildApiHeaders(new Headers({ 'X-Proxy-Auth': 'forjado' }), undefined);
    expect(h.has('x-proxy-auth')).toBe(false);
    expect(buildApiHeaders(new Headers(), '  ').has('x-proxy-auth')).toBe(false);
  });
  it('não muta o original', () => {
    const orig = new Headers({ 'x-proxy-auth': 'forjado' });
    buildApiHeaders(orig, 'x');
    expect(orig.get('x-proxy-auth')).toBe('forjado');
  });
});

describe('resolveApiUrl', () => {
  it('padrão, trim e barras finais', () => {
    expect(resolveApiUrl(undefined)).toBe('http://localhost:4000');
    expect(resolveApiUrl('  ')).toBe('http://localhost:4000');
    expect(resolveApiUrl(' https://api.x.com/// ')).toBe('https://api.x.com');
  });
  it('recusa inválidas', () => {
    for (const bad of [
      '/',
      'ftp://a.com',
      'https://u:p@a.com',
      'https://a.com?x=1',
      'https://a.com/#f',
    ]) {
      expect(() => resolveApiUrl(bad)).toThrow(/API_URL inválida/);
    }
  });
});
