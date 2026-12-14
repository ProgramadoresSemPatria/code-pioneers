// Fixtures dos E2E da stack real (jornada completa e smoke das trilhas).
import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page, type TestInfo } from '@playwright/test';
import { E2E_WEB_URL } from './stack-env.mjs';

export { expect };
export { E2E_WEB_URL };

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** FNV-1a de 32 bits: só para espalhar os IPs de teste, sem dependência nova. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * IP de teste (10.x.y.z) único por teste, repetição e tentativa. A api limita por IP (checagem 6/min, /auth
 * 10/min, avaliação 60/min) e, localmente, todos os testes sairiam de 127.0.0.1. O header `x-real-ip` simula a
 * borda da Vercel, que é quem o define em produção; o proxy do web o repassa só com o segredo do proxy (ADR 0020).
 * O limite continua valendo: cada aluno do teste fica no seu próprio contador.
 */
function testIp(info: TestInfo, salt = ''): string {
  const h = fnv1a(
    `${info.testId}|${info.repeatEachIndex}|${info.retry}|${info.workerIndex}|${Date.now()}|${salt}`,
  );
  return `10.${(h >>> 16) & 0xff}.${(h >>> 8) & 0xff}.${((h & 0xff) % 254) + 1}`;
}

/**
 * Troca o IP de teste no meio do teste. A jornada envia uma checagem por aula, e o limite é 6/min por IP
 * (COMPREHENSION_THROTTLE_LIMIT), com 60/min para o controller inteiro: trocar a cada módulo deixa folga sem
 * depender da borda do limite. O limite em si continua valendo dentro de cada IP.
 */
export async function rotateIp(page: Page, label: string): Promise<void> {
  await page.context().setExtraHTTPHeaders({ 'x-real-ip': testIp(test.info(), label) });
}

type Student = { name: string; email: string; password: string };

/** Aluno novo por teste: os 3 viewports rodam em paralelo no mesmo banco e o prático só aceita um envio por aluno. */
export function newStudent(info: TestInfo): Student {
  const tag = `${info.project.name}.w${info.workerIndex}.r${info.repeatEachIndex}.${Date.now().toString(36)}`;
  return {
    name: 'Ana Pioneira',
    email: `e2e.${tag}.${Math.random().toString(36).slice(2, 8)}@example.com`.toLowerCase(),
    password: 'senha-de-teste-e2e-123',
  };
}

export const test = base.extend({
  baseURL: E2E_WEB_URL,
  context: async ({ context }, use, testInfo) => {
    await context.setExtraHTTPHeaders({ 'x-real-ip': testIp(testInfo) });
    // Nenhuma requisição sai da máquina: só localhost passa. Uma tentativa bloqueada reprova o teste.
    const blocked: string[] = [];
    await context.route(
      (url) =>
        !(LOCAL_HOSTS.has(url.hostname) && (url.protocol === 'http:' || url.protocol === 'https:')),
      (route) => {
        const u = new URL(route.request().url());
        blocked.push(`${u.protocol}//${u.host}${u.pathname}`);
        return route.abort('blockedbyclient');
      },
    );
    await use(context);
    expect(blocked, 'requisições para fora de localhost').toEqual([]);
  },
});

/**
 * axe (WCAG 2.0/2.1 A e AA) na página atual, já com o conteúdo principal na tela. Anexa o relatório ao teste e
 * reprova em violação `serious`/`critical`, sem regra desligada nem exclusão. É `soft`: a jornada segue e o
 * relatório mostra todas as páginas com problema de uma vez.
 */
export async function checkA11y(page: Page, label: string): Promise<void> {
  // Espera as animações de entrada (Reveal) terminarem: no meio do fade a opacidade derruba o contraste e o axe
  // acusa um falso positivo. Animações infinitas (spinners) ficam de fora. Espera por estado, não por tempo.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  await test.info().attach(`axe-${label}.json`, {
    body: JSON.stringify(violations, null, 2),
    contentType: 'application/json',
  });
  const graves = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${v.impact} ${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`,
    );
  expect.soft(graves, `axe em ${label} (${page.url()})`).toEqual([]);
}

/** Cadastro pela tela, até chegar em /trilhas. */
export async function register(page: Page, s: Student): Promise<void> {
  await page.goto('/cadastro');
  await expect(page.getByRole('button', { name: 'Criar conta' })).toBeVisible();
  await checkA11y(page, 'cadastro');
  await page.getByLabel('Nome', { exact: true }).fill(s.name);
  await page.getByLabel('E-mail', { exact: true }).fill(s.email);
  await page.getByLabel('Senha', { exact: true }).fill(s.password);
  await page.getByRole('button', { name: 'Criar conta' }).click();

  // Primeira requisição de cada worker pode pegar a api fria (conexão do Prisma, argon2): folga só aqui.
  await expect(page.getByRole('heading', { name: 'Guarde este código' })).toBeVisible({
    timeout: 30_000,
  });
  await checkA11y(page, 'cadastro-codigo');
  await page.getByLabel('Guardei o código').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(page).toHaveURL(/\/trilhas$/);
}

/** Matrícula pela tela de trilhas, até chegar no painel com o nome da trilha. */
export async function enroll(page: Page, trailName: string): Promise<void> {
  await expect(page.getByRole('button', { name: `Escolher ${trailName}` })).toBeVisible();
  await checkA11y(page, 'trilhas');
  await page.getByRole('button', { name: `Escolher ${trailName}` }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Você só pode cursar uma trilha. Confirmar?')).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page).toHaveURL(/\/painel$/);
  await expect(page.getByRole('heading', { level: 1, name: trailName })).toBeVisible();
}
