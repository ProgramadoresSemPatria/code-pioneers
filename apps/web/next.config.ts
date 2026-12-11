import type { NextConfig } from 'next';

const api = (process.env.API_URL?.trim() || 'http://localhost:4000').replace(/\/+$/, '');

const config: NextConfig = {
  transpilePackages: ['@cp/shared'],
  rewrites() {
    return Promise.resolve([
      { source: '/api/:path*', destination: `${api}/:path*` },
      { source: '/.well-known/:path*', destination: `${api}/.well-known/:path*` },
    ]);
  },
};

export default config;
