import { describe, expect, it } from 'vitest';
import { routeDecision, safeNext } from '@/lib/routes';
import { config } from '@/proxy';

describe('routeDecision', () => {
  it('privada sem sessão vai para o login com next', () => {
    expect(routeDecision('/painel', '', false)).toEqual({ redirect: '/login?next=%2Fpainel' });
  });
  it('subrotas privadas e query entram no next', () => {
    expect(routeDecision('/aulas/123', '?x=1', false)).toEqual({
      redirect: `/login?next=${encodeURIComponent('/aulas/123?x=1')}`,
    });
    expect(routeDecision('/painel/qualquer-coisa', '', false)).toEqual({
      redirect: '/login?next=%2Fpainel%2Fqualquer-coisa',
    });
  });
  it('/conta é privada', () => {
    expect(routeDecision('/conta', '', false)).toEqual({ redirect: '/login?next=%2Fconta' });
    expect(routeDecision('/conta', '', true)).toBeNull();
  });
  it('prefixo só vale com / ou fim', () => {
    expect(routeDecision('/painelx', '', false)).toBeNull();
  });
  it('rotas públicas passam', () => {
    for (const p of ['/verify/ABC', '/login', '/cadastro', '/recuperar-senha', '/']) {
      expect(routeDecision(p, '', false)).toBeNull();
    }
  });
  it('/certificado/liberar é pública (o token vem no fragmento); o resto de /certificado segue privado', () => {
    expect(routeDecision('/certificado/liberar', '', false)).toBeNull();
    expect(routeDecision('/certificado/liberar/abc', '', false)).toEqual({
      redirect: '/login?next=%2Fcertificado%2Fliberar%2Fabc',
    });
    expect(routeDecision('/certificado', '', false)).not.toBeNull();
  });
  it('com sessão passa', () => {
    expect(routeDecision('/painel', '', true)).toBeNull();
  });
  it('direciona a página inicial ao painel quando há cookie de sessão', () => {
    expect(routeDecision('/', '', true)).toEqual({ redirect: '/painel' });
    expect(routeDecision('/login', '', true)).toBeNull();
  });
});

describe('safeNext', () => {
  it('aceita caminho interno', () => {
    expect(safeNext('/trilhas')).toBe('/trilhas');
    expect(safeNext('/aulas/1?x=2')).toBe('/aulas/1?x=2');
  });
  it.each([
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    '',
    null,
    undefined,
    '/a\\b',
    '/a\nb',
    '/a\u0085b',
    '/a\u007fb',
    '/\t/evil.com',
    'painel',
  ])('rejeita %j', (raw) => {
    expect(safeNext(raw)).toBe('/painel');
  });
  it.each([
    '/login',
    '/login?next=%2Fpainel',
    '/login/x',
    '/cadastro',
    '/cadastro?a=1',
    '/recuperar-senha',
    '/recuperar-senha/x',
    '/login#a',
  ])('recusa rota de autenticação %j', (raw) => {
    expect(safeNext(raw)).toBe('/painel');
  });
  it('não confunde prefixo parecido com rota de auth', () => {
    expect(safeNext('/loginx')).toBe('/loginx');
  });
  it.each(['/./login', '/a/../login', '/painel/../cadastro', '/%2e/login', '/./recuperar-senha'])(
    'recusa caminho que normaliza para rota de auth %j',
    (raw) => {
      expect(safeNext(raw)).toBe('/painel');
    },
  );
  it('aceita /./painel e devolve o raw', () => {
    expect(safeNext('/./painel')).toBe('/./painel');
  });
  it('usa o fallback informado', () => {
    expect(safeNext('//x', '/trilhas')).toBe('/trilhas');
  });
});

describe('matcher do proxy', () => {
  const re = new RegExp(`^${config.matcher[0]}$`);
  it.each(['/_next/static/a.js', '/favicon.ico', '/_next/image'])('não casa %s', (p) => {
    expect(re.test(p)).toBe(false);
  });
  // ADR 0020: /api e /.well-known passam pelo proxy para receber o x-proxy-auth.
  it.each(['/api/x', '/.well-known/x', '/.well-known/jwks.json', '/api/auth/me'])(
    'casa %s (encaminhamento à API)',
    (p) => {
      expect(re.test(p)).toBe(true);
    },
  );
  it.each([
    '/painel',
    '/aulas/123',
    '/aulas/l1.x',
    '/nao-existe.php',
    '/apiqualquer',
    '/_nextx',
    '/verify/ABC.DEF',
  ])('casa %s', (p) => {
    expect(re.test(p)).toBe(true);
  });
  it('routeDecision aguenta caminhos com ponto', () => {
    expect(routeDecision('/aulas/l1.x', '', false)).toEqual({
      redirect: '/login?next=%2Faulas%2Fl1.x',
    });
    expect(routeDecision('/verify/ABC.DEF', '', false)).toBeNull();
  });
});
