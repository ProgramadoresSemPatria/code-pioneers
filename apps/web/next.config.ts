import type { NextConfig } from 'next';

function resolveApiUrl(raw: string | undefined): string {
  const value = raw?.trim() || 'http://localhost:4000';
  const invalid = () =>
    new Error(
      'API_URL inválida: use uma URL absoluta http:// ou https:// sem usuário/senha, ?query ou #hash (ex.: https://api.exemplo.com).',
    );
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw invalid();
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw invalid();
  if (url.username || url.password || url.search || url.hash) throw invalid();
  return value.replace(/\/+$/, '');
}

const api = resolveApiUrl(process.env.API_URL);

// A CSP fica no proxy (nonce por request, ADR 0018); aqui só os cabeçalhos estáticos.
// Permissions-Policy não restringe fullscreen/encrypted-media/picture-in-picture: o iframe do YouTube os recebe via `allow=`.
const securityHeaders = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  },
];

const config: NextConfig = {
  transpilePackages: ['@cp/shared'],
  headers() {
    return Promise.resolve([{ source: '/:path*', headers: securityHeaders }]);
  },
  rewrites() {
    return Promise.resolve([
      { source: '/api/:path*', destination: `${api}/:path*` },
      { source: '/.well-known/:path*', destination: `${api}/.well-known/:path*` },
    ]);
  },
};

export default config;
