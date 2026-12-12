import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import type { TrailSummary } from '@cp/shared/dto/enrollment';

export const USUARIO = { id: 'u1', name: 'Ada Lovelace', email: 'ada@exemplo.com', role: 'STUDENT' };

export const TRILHAS: TrailSummary[] = [
  {
    slug: 'full-stack-engineer',
    name: 'Full Stack Engineer',
    description: 'Do HTML ao deploy: interfaces, APIs e banco de dados.',
  },
  {
    slug: 'ai-engineer',
    name: 'AI Engineer',
    description: 'Modelos, prompts e produtos com IA em produção.',
  },
  {
    slug: 'data-engineer',
    name: 'Data Engineer',
    description: 'Pipelines, modelagem e qualidade de dados.',
  },
];

/** Cookie `cp_session` + `GET /api/auth/me`. */
export async function comSessao(page: Page) {
  await page.context().addCookies([{ name: 'cp_session', value: 'teste', url: urlBase() }]);
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 200, json: USUARIO }));
}

function urlBase(): string {
  return `http://localhost:${process.env.E2E_PORT ?? 3000}`;
}

export async function mockTrilhas(page: Page) {
  await page.route('**/api/trails', (route) => route.fulfill({ status: 200, json: TRILHAS }));
}

/** axe sem violações `serious`/`critical`. */
export async function expectSemViolacoes(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  const graves = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect(graves).toEqual([]);
}
