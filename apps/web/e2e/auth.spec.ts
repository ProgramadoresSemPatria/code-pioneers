import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// A API real devolve o cookie de sessão; o proxy do Next só deixa /trilhas abrir com ele.
const sessao = { 'set-cookie': 'cp_session=teste; Path=/; SameSite=Lax' };
const user = { id: 'u1', name: 'Ada Lovelace', email: 'ada@exemplo.com', role: 'STUDENT' };

async function preencher(page: Page, senha = 'senha-forte-1') {
  await page.getByLabel('Nome').fill('Ada Lovelace');
  await page.getByLabel('E-mail').fill('ada@exemplo.com');
  await page.getByLabel('Senha').fill(senha);
}

test.describe('cadastro (/cadastro)', () => {
  test('201 leva para /trilhas', async ({ page }) => {
    await page.route('**/api/auth/register', (route) =>
      route.fulfill({ status: 201, json: user, headers: sessao }),
    );
    await page.goto('/cadastro');
    await preencher(page);
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await expect(page).toHaveURL('/trilhas');
  });

  test('409 EMAIL_TAKEN mostra o alerta com link Entrar', async ({ page }) => {
    await page.route('**/api/auth/register', (route) =>
      route.fulfill({
        status: 409,
        json: { error: { code: 'EMAIL_TAKEN', message: 'e-mail em uso' } },
      }),
    );
    await page.goto('/cadastro');
    await preencher(page);
    await page.getByRole('button', { name: 'Criar conta' }).click();
    const alerta = page.locator('[role="alert"][data-tone]');
    await expect(alerta).toContainText('Este e-mail já tem conta');
    await expect(alerta.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');
  });

  test('duplo clique envia uma requisição só', async ({ page }) => {
    let chamadas = 0;
    await page.route('**/api/auth/register', async (route) => {
      chamadas += 1;
      await new Promise((r) => setTimeout(r, 300));
      await route.fulfill({ status: 201, json: user, headers: sessao });
    });
    await page.goto('/cadastro');
    await preencher(page);
    await page.getByRole('button', { name: 'Criar conta' }).dblclick();
    await expect(page).toHaveURL('/trilhas');
    expect(chamadas).toBe(1);
  });

  test('falha de rede mostra "Não foi possível conectar"', async ({ page }) => {
    await page.route('**/api/auth/register', (route) => route.abort());
    await page.goto('/cadastro');
    await preencher(page);
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await expect(page.locator('[role="alert"][data-tone]')).toContainText('Não foi possível conectar');
  });

  test('senha curta mostra o erro do campo e não chama a API', async ({ page }) => {
    let chamadas = 0;
    await page.route('**/api/auth/register', (route) => {
      chamadas += 1;
      return route.fulfill({ status: 201, json: user, headers: sessao });
    });
    await page.goto('/cadastro');
    await preencher(page, '1234567');
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await expect(page.getByText('A senha precisa de pelo menos 8 caracteres.')).toBeVisible();
    expect(chamadas).toBe(0);
  });

  test('não tem violações serious/critical no axe', async ({ page }) => {
    await page.goto('/cadastro');
    await expect(page.getByLabel('Nome')).toBeVisible();
    await page.waitForTimeout(1200);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const graves = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(graves.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
});

test.describe('login (/login)', () => {
  async function entrar(page: Page) {
    await page.getByLabel('E-mail').fill('ada@exemplo.com');
    await page.getByLabel('Senha').fill('senha-forte-1');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  }
  const ok = (route: import('@playwright/test').Route) =>
    route.fulfill({ status: 200, json: user, headers: sessao });

  test('200 leva para /painel', async ({ page }) => {
    await page.route('**/api/auth/login', ok);
    await page.goto('/login');
    await entrar(page);
    await expect(page).toHaveURL('/painel');
  });

  test('next seguro é respeitado', async ({ page }) => {
    await page.route('**/api/auth/login', ok);
    await page.goto('/login?next=%2Faulas%2F1');
    await entrar(page);
    await expect(page).toHaveURL('/aulas/1');
  });

  test('next malicioso (//evil.com) é ignorado', async ({ page }) => {
    await page.route('**/api/auth/login', ok);
    await page.goto('/login?next=%2F%2Fevil.com');
    await entrar(page);
    await expect(page).toHaveURL('/painel');
  });

  test('401 mostra "E-mail ou senha incorretos."', async ({ page }) => {
    await page.route('**/api/auth/login', (route) =>
      route.fulfill({
        status: 401,
        json: { error: { code: 'INVALID_CREDENTIALS', message: 'x' } },
      }),
    );
    await page.goto('/login');
    await entrar(page);
    await expect(page.locator('[role="alert"][data-tone]')).toContainText(
      'E-mail ou senha incorretos.',
    );
  });

  test('campos vazios mostram erros e não chamam a API', async ({ page }) => {
    let chamadas = 0;
    await page.route('**/api/auth/login', (route) => {
      chamadas += 1;
      return ok(route);
    });
    await page.goto('/login');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByText('Informe um e-mail válido.')).toBeVisible();
    await expect(page.getByText('Informe sua senha.')).toBeVisible();
    expect(chamadas).toBe(0);
  });

  test('tem o link Esqueci a senha', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('link', { name: 'Esqueci a senha' })).toHaveAttribute(
      'href',
      '/recuperar-senha',
    );
  });

  test('não tem violações serious/critical no axe', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByLabel('E-mail')).toBeVisible();
    await page.waitForTimeout(1200);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const graves = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(graves.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
});

test('/painel sem sessão vai para /login?next=%2Fpainel', async ({ page }) => {
  await page.goto('/painel');
  await expect(page).toHaveURL('/login?next=%2Fpainel');
});
