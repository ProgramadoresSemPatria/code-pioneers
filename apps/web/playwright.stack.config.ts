import { defineConfig } from '@playwright/test';
import { E2E_PROXY_SECRET } from './e2e/proxy-secret.mjs';
import { STACK_SPECS, VIEWPORT_PROJECTS } from './e2e/support/projects';
import { E2E_API_URL, E2E_STACK } from './e2e/support/stack-env.mjs';

// Stack real da jornada (e2e/jornada-completa.spec.ts e e2e/trilhas.spec.ts): banco e Redis só do E2E, zerados
// a cada subida, migrations, seed, GitHub falso, api e jobs com AI_MODE=mock. Ver e2e/support/stack.mjs.
// Precisa de Postgres e Redis (docker compose up -d). Roda com `pnpm e2e:stack`.
export default defineConfig({
  testDir: 'e2e',
  testMatch: STACK_SPECS,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'list' : [['list']],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: VIEWPORT_PROJECTS,
  webServer: [
    {
      command: 'node e2e/support/stack.mjs',
      // Responde 403 sem o segredo do proxy: para o Playwright, 403 já conta como "no ar".
      url: `${E2E_API_URL}/health`,
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      // Build próprio: não depende de outro servidor ter rodado `pnpm build` antes (nem serve um .next velho).
      command: `pnpm build && pnpm exec next start -p ${E2E_STACK.webPort}`,
      timeout: 180_000,
      port: E2E_STACK.webPort,
      env: { ...process.env, API_URL: E2E_API_URL, PROXY_SHARED_SECRET: E2E_PROXY_SECRET },
      reuseExistingServer: !process.env.CI,
    },
  ],
});
