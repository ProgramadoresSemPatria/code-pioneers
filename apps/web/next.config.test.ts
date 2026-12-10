import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it('reescreve /api e /.well-known para API_URL', async () => {
  vi.stubEnv('API_URL', 'https://api.exemplo.com');
  const { default: cfg } = await import('./next.config');
  expect(await cfg.rewrites!()).toEqual([
    { source: '/api/:path*', destination: 'https://api.exemplo.com/:path*' },
    { source: '/.well-known/:path*', destination: 'https://api.exemplo.com/.well-known/:path*' },
  ]);
});

it('sem API_URL usa http://localhost:4000', async () => {
  vi.stubEnv('API_URL', '');
  delete process.env.API_URL;
  const { default: cfg } = await import('./next.config');
  expect(await cfg.rewrites!()).toEqual([
    { source: '/api/:path*', destination: 'http://localhost:4000/:path*' },
    { source: '/.well-known/:path*', destination: 'http://localhost:4000/.well-known/:path*' },
  ]);
});
