import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ORIGEM } from './fixtures/resultado';

const user = { id: 'u1', name: 'Ada Lovelace', email: 'ada@exemplo.com', role: 'STUDENT' };
const CODIGO = 'MNPQ-RSTV-WXYZ';

async function comSessao(page: Page) {
  await page.context().addCookies([{ name: 'cp_session', value: 'teste', url: ORIGEM }]);
  await page.route('**/api/auth/me', (route) => route.fulfill({ status: 200, json: user }));
}

test('/conta sem sessão vai para /login?next=%2Fconta', async ({ page }) => {
  await page.goto('/conta');
  await expect(page).toHaveURL('/login?next=%2Fconta');
});

test('mostra nome e e-mail', async ({ page }) => {
  await comSessao(page);
  await page.goto('/conta');
  await expect(page.getByRole('heading', { name: 'Minha conta' })).toBeVisible();
  await expect(page.getByText('Ada Lovelace')).toBeVisible();
  await expect(page.getByText('ada@exemplo.com')).toBeVisible();
});

test('sessão expirada (401 em /auth/me) volta ao login', async ({ page }) => {
  await page.context().addCookies([{ name: 'cp_session', value: 'velho', url: ORIGEM }]);
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED', message: 'x' } } }),
  );
  await page.goto('/conta');
  await expect(page).toHaveURL('/login?next=%2Fconta');
});

test('gera novo código com a senha e Concluir volta ao início', async ({ page }) => {
  await comSessao(page);
  let corpo: unknown;
  await page.route('**/api/auth/recovery-code', (route) => {
    corpo = route.request().postDataJSON();
    return route.fulfill({ status: 200, json: { recoveryCode: CODIGO } });
  });
  await page.goto('/conta');
  await page.getByLabel('Senha atual').fill('senha-forte-1');
  await page.getByRole('button', { name: 'Gerar novo código' }).click();

  await expect(page.getByRole('heading', { name: 'Guarde o novo código' })).toBeFocused();
  await expect(page.getByTestId('recovery-code')).toHaveText(CODIGO);
  expect(corpo).toEqual({ password: 'senha-forte-1' });
  await expect(page).toHaveURL('/conta');

  const concluir = page.getByRole('button', { name: 'Concluir' });
  await expect(concluir).toBeDisabled();
  await page.getByLabel('Guardei o código').check();
  await concluir.click();

  await expect(page.getByTestId('recovery-code')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Código de recuperação' })).toBeFocused();
  await expect(page.getByLabel('Senha atual')).toHaveValue('');
});

test('senha errada mostra o erro no campo e não mostra código', async ({ page }) => {
  await comSessao(page);
  await page.route('**/api/auth/recovery-code', (route) =>
    route.fulfill({
      status: 401,
      json: { error: { code: 'INVALID_CREDENTIALS', message: 'x' } },
    }),
  );
  await page.goto('/conta');
  await page.getByLabel('Senha atual').fill('errada-123');
  await page.getByRole('button', { name: 'Gerar novo código' }).click();
  await expect(page.getByText('Senha incorreta.')).toBeVisible();
  await expect(page.getByTestId('recovery-code')).toHaveCount(0);
});

test('senha vazia não chama a API', async ({ page }) => {
  await comSessao(page);
  let chamadas = 0;
  await page.route('**/api/auth/recovery-code', (route) => {
    chamadas += 1;
    return route.fulfill({ status: 200, json: { recoveryCode: CODIGO } });
  });
  await page.goto('/conta');
  await page.getByRole('button', { name: 'Gerar novo código' }).click();
  await expect(page.getByText('Informe sua senha atual.')).toBeVisible();
  await expect(page.getByLabel('Senha atual')).toBeFocused();
  expect(chamadas).toBe(0);
});

test('Sair encerra a sessão e vai para /login', async ({ page }) => {
  await comSessao(page);
  let saiu = false;
  await page.route('**/api/auth/logout', (route) => {
    saiu = true;
    return route.fulfill({ status: 204, headers: { 'set-cookie': 'cp_session=; Path=/; Max-Age=0' } });
  });
  await page.goto('/conta');
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL('/login');
  expect(saiu).toBe(true);
});

test('Sair apaga o token de liberação guardado no sessionStorage', async ({ page }) => {
  await comSessao(page);
  await page.route('**/api/auth/logout', (route) => route.fulfill({ status: 204 }));
  await page.goto('/conta');
  await page.evaluate(() =>
    sessionStorage.setItem('cp_release_token', JSON.stringify({ t: 'A'.repeat(43), exp: Date.now() + 60_000 })),
  );
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL('/login');
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
});

async function graves(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

test('não tem violações serious/critical no axe (formulário e passo do código)', async ({ page }) => {
  await comSessao(page);
  await page.route('**/api/auth/recovery-code', (route) =>
    route.fulfill({ status: 200, json: { recoveryCode: CODIGO } }),
  );
  await page.goto('/conta');
  await expect(page.getByText('Ada Lovelace')).toBeVisible();
  await page.waitForTimeout(1200);
  expect(await graves(page)).toEqual([]);

  await page.getByLabel('Senha atual').fill('senha-forte-1');
  await page.getByRole('button', { name: 'Gerar novo código' }).click();
  await expect(page.getByTestId('recovery-code')).toBeVisible();
  await page.waitForTimeout(1200);
  expect(await graves(page)).toEqual([]);
});
