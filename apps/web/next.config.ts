import type { NextConfig } from 'next';
import { resolveApiUrl } from './src/lib/api-proxy';

// Em produção na Vercel o segredo do proxy é obrigatório (sem ele a API responde 403 a tudo). Nunca imprime o valor.
if (
  process.env.VERCEL_ENV === 'production' &&
  (process.env.PROXY_SHARED_SECRET ?? '').trim().length < 32
) {
  throw new Error(
    'PROXY_SHARED_SECRET ausente ou curto (mínimo 32 caracteres) em produção (ADR 0020).',
  );
}
// O segredo fixo dos E2E (prefixo e2e-only-) é público no repositório: nunca vale em produção.
if (
  process.env.VERCEL_ENV === 'production' &&
  (process.env.PROXY_SHARED_SECRET ?? '').trim().toLowerCase().startsWith('e2e-only-')
) {
  throw new Error(
    'PROXY_SHARED_SECRET é um segredo de teste (prefixo e2e-only-) e não pode ser usado em produção (ADR 0020).',
  );
}

// Só valida no boot/build (falha rápida); o encaminhamento para a API é feito no proxy.ts (ADR 0020).
// Em produção na Vercel, só https:// (o tráfego até a API leva o segredo do proxy e o cookie de sessão).
resolveApiUrl(process.env.API_URL, process.env.VERCEL_ENV === 'production');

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

// Link de liberação do certificado: o token está na URL. Sem Referer para ninguém e fora de buscadores.
// Vem DEPOIS da regra global: quando duas regras casam, o Next aplica a última para a mesma chave.
const releaseHeaders = [
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
];

const config: NextConfig = {
  transpilePackages: ['@cp/shared'],
  // Não anuncia o framework (X-Powered-By: Next.js).
  poweredByHeader: false,
  headers() {
    return Promise.resolve([
      { source: '/:path*', headers: securityHeaders },
      { source: '/certificado/liberar/:path*', headers: releaseHeaders },
    ]);
  },
};

export default config;
