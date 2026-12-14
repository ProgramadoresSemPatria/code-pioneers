import { defineConfig, devices } from '@playwright/test';
import { E2E_PROXY_SECRET } from './e2e/proxy-secret.mjs';
import { E2E_API_URL, E2E_STACK } from './e2e/support/stack-env.mjs';

const port = Number(process.env.E2E_PORT ?? 3123);
// API falsa só para o /verify do servidor (e2e/fake-api.mjs). Porta fixa, nunca a 4000 da API real de dev.
const fakeApiPort = Number(process.env.E2E_FAKE_API_PORT ?? 4123);

// Os webServers sobem EM SEQUÊNCIA, na ordem da lista: o web da stack real reaproveita o build do primeiro.
export default defineConfig({
  testDir: 'e2e',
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
  projects: [
    {
      name: 'desktop-1440',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'tablet-768',
      use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 } },
    },
    {
      name: 'mobile-390',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } },
    },
  ],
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
    // Stack real da jornada (e2e/jornada-completa.spec.ts e e2e/trilhas.spec.ts): banco e Redis só do E2E, zerados
    // a cada subida, migrations, seed, GitHub falso, api e jobs com AI_MODE=mock. Ver e2e/support/stack.mjs.
    {
      command: 'node e2e/support/stack.mjs',
      // Responde 403 sem o segredo do proxy: para o Playwright, 403 já conta como "no ar".
      url: `${E2E_API_URL}/health`,
      timeout: 300_000,
      reuseExistingServer: !process.env.CI,
    },
    {
      command: `pnpm exec next start -p ${E2E_STACK.webPort}`,
      timeout: 60_000,
      port: E2E_STACK.webPort,
      env: { ...process.env, API_URL: E2E_API_URL, PROXY_SHARED_SECRET: E2E_PROXY_SECRET },
      reuseExistingServer: !process.env.CI,
    },
  ],
});
