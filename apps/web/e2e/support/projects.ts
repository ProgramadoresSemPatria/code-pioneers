// Viewports e divisão das specs, compartilhados por playwright.config.ts (mocks) e playwright.stack.config.ts
// (stack real). Cada config sobe só os servidores das suas specs: rodar um mock não exige Postgres nem Redis.
import { devices, type Project } from '@playwright/test';

/** Specs que rodam na stack real (api, jobs, Postgres e Redis): só a config da stack as executa. */
export const STACK_SPECS = ['jornada-completa.spec.ts', 'trilhas.spec.ts'];

export const VIEWPORT_PROJECTS: Project[] = [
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
];
