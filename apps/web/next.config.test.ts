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
  expect(rules).toHaveLength(1);
  expect(rules[0]?.source).toBe('/:path*');
  const h = Object.fromEntries(rules[0]!.headers.map((x) => [x.key, x.value]));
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
