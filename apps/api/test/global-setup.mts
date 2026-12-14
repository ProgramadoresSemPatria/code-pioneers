import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDevEnv } from '../src/common/load-dev-env.js';

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export default function globalSetup(): void {
  loadDevEnv({ startDir: apiDir });

  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    throw new Error(
      'DATABASE_URL_TEST não definida: defina a URL do banco de teste antes de rodar os testes e2e.',
    );
  }

  const require = createRequire(import.meta.url);
  const prismaCli = require.resolve('prisma/build/index.js');

  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: apiDir,
    env: {
      ...process.env,
      DATABASE_URL: testUrl,
    },
    stdio: 'inherit',
  });
}
