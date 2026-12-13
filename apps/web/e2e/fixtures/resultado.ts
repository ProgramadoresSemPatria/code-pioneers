import type { Page } from '@playwright/test';
import type { FinalizeResult, ReleaseViewDto } from '@cp/shared/dto/result';
import { mockOverview, overview } from './aprendizagem';

type Status = 'IN_PROGRESS' | 'ASSESSING' | 'APPROVED' | 'CERTIFIED';

// Mesma origem do baseURL do Playwright; o token tem 43 caracteres base64url.
export const ORIGEM = `http://localhost:${process.env.E2E_PORT ?? 3000}`;
export const TOKEN = 'tokAbc123_-'.padEnd(43, 'A');
export const TOKEN_2 = 'tokNovo456_-'.padEnd(43, 'B');

export const RELEASE: ReleaseViewDto = {
  url: `${ORIGEM}/certificado/liberar/${TOKEN}`,
  code: 'ABCD-EFGH-JKMN',
  expiresAt: '2030-01-01T12:00:00.000Z',
};
export const RELEASE_2: ReleaseViewDto = {
  ...RELEASE,
  url: `${ORIGEM}/certificado/liberar/${TOKEN_2}`,
  code: 'PQRS-TVWX-1234',
};

export const APROVADO: FinalizeResult = {
  result: 'passed',
  total: 82.5,
  level: 'approved',
  breakdown: { exam: 16, practical: 24, interview: 28, tracking: 14.5 },
  failedStages: [],
};

export const REPROVADO: FinalizeResult = {
  result: 'failed',
  total: 55,
  level: null,
  breakdown: { exam: 8, practical: 12, interview: 25, tracking: 10 },
  failedStages: ['exam', 'practical'],
};

export async function mockMatricula(page: Page, status: Status) {
  const base = overview();
  await mockOverview(page, { ...base, enrollment: { ...base.enrollment!, status } });
}

/** Responde `POST /api/enrollments/e1/finalize`; devolve o contador e os corpos recebidos. */
export async function mockFinalize(page: Page, body: FinalizeResult, delayMs = 0) {
  const calls: unknown[] = [];
  await page.route('**/api/enrollments/e1/finalize', async (route) => {
    calls.push(route.request().postDataJSON());
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    await route.fulfill({ status: 200, json: body });
  });
  return calls;
}
