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

describe('buildApiHeaders: IP do cliente', () => {
  const S = 's3gredo-com-mais-de-32-caracteres-xx';
  it('remove os headers de IP do cliente', () => {
    const h = buildApiHeaders(
      new Headers({
        'x-forwarded-for': '1.1.1.1',
        forwarded: 'for=1.1.1.1',
        'x-real-ip': '2.2.2.2',
      }),
      S,
    );
    expect(h.has('x-forwarded-for')).toBe(false);
    expect(h.has('forwarded')).toBe(false);
    expect(h.has('x-real-ip')).toBe(false);
  });
  it('x-client-ip vindo do cliente nunca passa', () => {
    expect(buildApiHeaders(new Headers({ 'x-client-ip': '9.9.9.9' }), S).has('x-client-ip')).toBe(
      false,
    );
    const h = buildApiHeaders(new Headers({ 'x-client-ip': '9.9.9.9', 'x-real-ip': '2.2.2.2' }), S);
    expect(h.get('x-client-ip')).toBe('2.2.2.2');
  });
  it('x-client-ip = x-real-ip da Vercel (tem precedência sobre XFF)', () => {
    const h = buildApiHeaders(
      new Headers({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '1.1.1.1' }),
      S,
    );
    expect(h.get('x-client-ip')).toBe('203.0.113.7');
  });
  it('fallback: primeiro valor do x-forwarded-for', () => {
    const h = buildApiHeaders(new Headers({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }), S);
    expect(h.get('x-client-ip')).toBe('203.0.113.7');
  });
  it('aceita IPv6', () => {
    expect(buildApiHeaders(new Headers({ 'x-real-ip': '2001:db8::1' }), S).get('x-client-ip')).toBe(
      '2001:db8::1',
    );
  });
  it.each([
    'abc',
    '999.1.1.1',
    '1.1.1',
    '1.1.1.1:80',
    '[::1]',
    'fe80::1%eth0',
    '1.1.1.1 evil',
    ':::',
  ])('IP inválido (%s) é descartado', (bad) => {
    const h = buildApiHeaders(new Headers({ 'x-real-ip': bad }), S);
    expect(h.has('x-client-ip')).toBe(false);
    expect(h.has('x-real-ip')).toBe(false);
  });
  it('sem segredo não envia x-client-ip', () => {
    const h = buildApiHeaders(new Headers({ 'x-real-ip': '203.0.113.7' }), undefined);
    expect(h.has('x-client-ip')).toBe(false);
    expect(h.has('x-real-ip')).toBe(false);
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

describe('buildApiHeaders: referer', () => {
  it('não encaminha o Referer do navegador (pode carregar token de URL)', () => {
    const incoming = new Headers({ referer: 'https://web.exemplo.com/certificado/liberar/segredo' });
    expect(buildApiHeaders(incoming, 's3gredo').has('referer')).toBe(false);
    expect(buildApiHeaders(incoming, undefined).has('referer')).toBe(false);
  });
});

describe('resolveApiUrl em produção (requireHttps)', () => {
  it('aceita https', () => {
    expect(resolveApiUrl('https://api.x.com/', true)).toBe('https://api.x.com');
  });
  it('recusa http e valor ausente (não cai no localhost)', () => {
    for (const bad of ['http://api.x.com', undefined, '  ']) {
      expect(() => resolveApiUrl(bad, true)).toThrow(/API_URL inválida/);
    }
  });
});
