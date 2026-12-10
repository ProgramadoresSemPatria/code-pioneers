import { defineConfig } from 'prisma/config';
import { loadDevEnv } from './src/common/load-dev-env';

loadDevEnv();

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env.DATABASE_URL ?? '',
  },
});
