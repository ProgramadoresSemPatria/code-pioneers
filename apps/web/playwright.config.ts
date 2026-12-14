import { defineConfig } from '@playwright/test';
import { E2E_PROXY_SECRET } from './e2e/proxy-secret.mjs';
import { STACK_SPECS, VIEWPORT_PROJECTS } from './e2e/support/projects';

// E2E com API falsa: não precisa de Postgres nem Redis. As specs da stack real ficam em playwright.stack.config.ts.
const port = Number(process.env.E2E_PORT ?? 3123);
// API falsa só para o /verify do servidor (e2e/fake-api.mjs). Porta fixa, nunca a 4000 da API real de dev.
const fakeApiPort = Number(process.env.E2E_FAKE_API_PORT ?? 4123);

export default defineConfig({
  testDir: 'e2e',
  testIgnore: STACK_SPECS,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // Retry só no CI: localmente uma falha intermitente aparece, não fica escondida.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'list' : [['list']],
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: VIEWPORT_PROJECTS,
  webServer: [
    {
      command: 'node e2e/fake-api.mjs',
      port: fakeApiPort,
      env: { ...process.env, E2E_FAKE_API_PORT: String(fakeApiPort), PROXY_SHARED_SECRET: E2E_PROXY_SECRET },
      // Nunca reaproveita o que já estiver na porta: poderia ser a API real.
      reuseExistingServer: false,
    },
    {
      command: `pnpm build && pnpm exec next start -p ${port}`,
      timeout: 180_000,
      port,
      // Isola os E2E da API real: o servidor do Next só alcança a API falsa (404 fora de /verify/:code).
      env: { ...process.env, API_URL: `http://127.0.0.1:${fakeApiPort}`, PROXY_SHARED_SECRET: E2E_PROXY_SECRET },
      reuseExistingServer: !process.env.CI,
    },
  ],
});
