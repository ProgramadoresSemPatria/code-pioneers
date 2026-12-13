import type { NextConfig } from 'next';
import { resolveApiUrl } from './src/lib/api-proxy';

// Só valida no boot/build (falha rápida); o encaminhamento para a API é feito no proxy.ts (ADR 0020).
resolveApiUrl(process.env.API_URL);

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
};

export default config;
