import type { Page } from '@playwright/test';
import type { FinalizeResult, ReleaseViewDto, ResultView } from '@cp/shared/dto/result';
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

export const CODIGO = 'TLFS26-147A-DGKP-SWZD';

export function resultView(
  base: FinalizeResult,
  status: ResultView['status'],
  certificate: ResultView['certificate'] = null,
): ResultView {
  return {
    enrollmentId: 'e1',
    status,
    trail: { slug: 'full-stack-engineer', name: 'Full Stack Engineer' },
    result: base.result,
    total: base.total,
    level: base.level,
    breakdown: base.breakdown,
    failedStages: base.failedStages,
    certificate,
  };
}

/** Responde `GET /api/enrollments/me/result`: corpo (200), 404 NO_RESULT ou 500. Devolve o contador. */
export async function mockResult(page: Page, ...respostas: Array<ResultView | 404 | 500>) {
  const calls = { n: 0 };
  await page.route('**/api/enrollments/me/result', (route) => {
    const r = respostas[Math.min(calls.n, respostas.length - 1)]!;
    calls.n += 1;
    if (r === 404) return route.fulfill({ status: 404, json: { error: { code: 'NO_RESULT', message: 'x' } } });
    if (r === 500) return route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'x' } } });
    return route.fulfill({ status: 200, json: r });
  });
  return calls;
}

/** Conta chamadas a `/finalize` (para provar que o carregamento não finaliza). */
export async function contarFinalize(page: Page) {
  const calls = { n: 0 };
  await page.route('**/api/enrollments/*/finalize', (route) => {
    calls.n += 1;
    return route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'x' } } });
  });
  return calls;
}

/** Overview sem matrícula ativa (após reprovar). */
export async function mockSemMatricula(page: Page) {
  const base = overview();
  await mockOverview(page, { ...base, enrollment: null });
}
