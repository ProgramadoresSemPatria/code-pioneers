import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it('não define rewrites (o encaminhamento da API vive no proxy.ts)', async () => {
  const { default: cfg } = await import('./next.config');
  expect(cfg.rewrites).toBeUndefined();
});

it('headers() aplica os 4 cabeçalhos de segurança em /:path* e não duplica a CSP', async () => {
  const { default: cfg } = await import('./next.config');
  const rules = await cfg.headers!();
  // Regras conferidas pelo nome (source), não pela contagem: uma regra a mais ou a menos ainda falha aqui.
  expect(rules.map((r) => r.source)).toEqual(['/:path*', '/certificado/liberar/:path*']);
  const global = rules.find((r) => r.source === '/:path*');
  const h = Object.fromEntries(global!.headers.map((x) => [x.key, x.value]));
  expect(h).toEqual({
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy':
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  });
  expect(h['Strict-Transport-Security']).not.toContain('preload');
  expect(h['Permissions-Policy']).not.toMatch(/fullscreen|encrypted-media|picture-in-picture/);
});

for (const bad of ['/', 'api.exemplo.com', 'ftp://api.exemplo.com', 'localhost:4000']) {
  it(`API_URL inválida (${bad}) faz o config lançar erro claro em pt-BR`, async () => {
    vi.stubEnv('API_URL', bad);
    await expect(import('./next.config')).rejects.toThrow(/API_URL inválida.*http/);
  });
}

for (const [nome, bad] of [
  ['usuário e senha', 'https://user:segredo@api.exemplo.com'],
  ['só usuário', 'https://user@api.exemplo.com'],
  ['query', 'https://api.exemplo.com?x=1'],
  ['hash', 'https://api.exemplo.com/#frag'],
] as const) {
  it(`API_URL com ${nome} é recusada`, async () => {
    vi.stubEnv('API_URL', bad);
    await expect(import('./next.config')).rejects.toThrow(/sem usuário\/senha, \?query ou #hash/);
  });
}

it('a mensagem de erro da API_URL não ecoa o valor informado', async () => {
  vi.stubEnv('API_URL', 'https://user:segredo-123@interno.corp:4000');
  const msg = await import('./next.config').then(
    () => '',
    (e: Error) => e.message,
  );
  expect(msg).toContain('API_URL inválida');
  expect(msg).not.toContain('segredo-123');
  expect(msg).not.toContain('interno.corp');
});

it('em produção na Vercel, PROXY_SHARED_SECRET vazio ou curto derruba o build sem ecoar o valor', async () => {
  vi.stubEnv('VERCEL_ENV', 'production');
  for (const bad of ['', '   ', 'curto-segredo-123']) {
    vi.resetModules();
    vi.stubEnv('PROXY_SHARED_SECRET', bad);
    const msg = await import('./next.config').then(
      () => '',
      (e: Error) => e.message,
    );
    expect(msg).toContain('PROXY_SHARED_SECRET');
    if (bad.trim()) expect(msg).not.toContain(bad);
  }
});

it('em produção na Vercel, segredo com 32+ caracteres passa; fora de produção não exige', async () => {
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('API_URL', 'https://api.exemplo.com'); // P24: produção exige API_URL https
  vi.stubEnv('PROXY_SHARED_SECRET', ' '.concat('a'.repeat(32), ' '));
  await expect(import('./next.config')).resolves.toBeDefined();
  vi.resetModules();
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('PROXY_SHARED_SECRET', '');
  await expect(import('./next.config')).resolves.toBeDefined();
});

it('em produção na Vercel, o segredo de teste do E2E (prefixo e2e-only-) derruba o build sem ecoar o valor', async () => {
  vi.stubEnv('VERCEL_ENV', 'production');
  const bad = ' E2E-Only-proxy-secret-not-a-credential-0123456789 ';
  vi.stubEnv('PROXY_SHARED_SECRET', bad);
  const msg = await import('./next.config').then(
    () => '',
    (e: Error) => e.message,
  );
  expect(msg).toContain('PROXY_SHARED_SECRET');
  expect(msg).not.toContain(bad.trim());
  vi.resetModules();
  vi.stubEnv('VERCEL_ENV', 'preview');
  await expect(import('./next.config')).resolves.toBeDefined();
});

it('/certificado/liberar/:path* vem depois da global e define no-referrer + noindex', async () => {
  const { default: cfg } = await import('./next.config');
  const rules = await cfg.headers!();
  expect(rules[0]?.source).toBe('/:path*');
  expect(rules[1]?.source).toBe('/certificado/liberar/:path*');
  const h = Object.fromEntries(rules[1]!.headers.map((x) => [x.key, x.value]));
  expect(h).toEqual({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' });
});

it('em produção na Vercel, API_URL ausente ou http derruba o build; https passa (P24)', async () => {
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('PROXY_SHARED_SECRET', 'a'.repeat(32));
  for (const bad of ['', 'http://api.exemplo.com']) {
    vi.resetModules();
    vi.stubEnv('API_URL', bad);
    await expect(import('./next.config')).rejects.toThrow(/API_URL inválida: em produção use .*https/);
  }
  vi.resetModules();
  vi.stubEnv('API_URL', 'https://api.exemplo.com');
  await expect(import('./next.config')).resolves.toBeDefined();
});

it('não anuncia o framework (poweredByHeader: false)', async () => {
  const { default: cfg } = await import('./next.config');
  expect(cfg.poweredByHeader).toBe(false);
});
