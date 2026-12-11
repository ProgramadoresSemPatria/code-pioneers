import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// A API real devolve o cookie de sessão; o proxy do Next só deixa /trilhas abrir com ele.
const sessao = { 'set-cookie': 'cp_session=teste; Path=/; SameSite=Lax' };
const user = { id: 'u1', name: 'Ada Lovelace', email: 'ada@exemplo.com', role: 'STUDENT' };
const CODIGO = 'ABCD-EFGH-JKMN';
const cadastrado = { ...user, recoveryCode: CODIGO };

async function axeGraves(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

async function preencher(page: Page, senha = 'senha-forte-1') {
  await page.getByLabel('Nome').fill('Ada Lovelace');
  await page.getByLabel('E-mail').fill('ada@exemplo.com');
  await page.getByLabel('Senha').fill(senha);
}

test.describe('cadastro (/cadastro)', () => {
  test('201 mostra o código e só vai para /trilhas depois de confirmar', async ({ page }) => {
    await page.route('**/api/auth/register', (route) =>
      route.fulfill({ status: 201, json: cadastrado, headers: sessao }),
    );
    await page.goto('/cadastro');
    await preencher(page);
    await page.getByRole('button', { name: 'Criar conta' }).click();

    const titulo = page.getByRole('heading', { name: 'Guarde este código' });
    await expect(titulo).toBeFocused();
    await expect(page.getByTestId('recovery-code')).toHaveText(CODIGO);
    await expect(page.getByText('aparece só uma vez')).toBeVisible();

    const continuar = page.getByRole('button', { name: 'Continuar' });
    await expect(continuar).toBeDisabled();
    await expect(page).toHaveURL('/cadastro');
    await page.getByLabel('Guardei o código').check();
    await expect(continuar).toBeEnabled();
    await continuar.click();
    await expect(page).toHaveURL('/trilhas');
  });

  test('Copiar põe o código na área de transferência e avisa', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.route('**/api/auth/register', (route) =>
      route.fulfill({ status: 201, json: cadastrado, headers: sessao }),
    );
    await page.goto('/cadastro');
    await preencher(page);
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await page.getByRole('button', { name: 'Copiar' }).click();
    await expect(page.getByRole('status')).toHaveText('Código copiado.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(CODIGO);
  });

  test('se copiar falhar, avisa e seleciona o código', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: () => Promise.reject(new Error('negado')) },
      });
    });
    await page.route('**/api/auth/register', (route) =>
      route.fulfill({ status: 201, json: cadastrado, headers: sessao }),
    );
    await page.goto('/cadastro');
    await preencher(page);
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await page.getByRole('button', { name: 'Copiar' }).click();
    await expect(page.getByRole('status')).toContainText('Não foi possível copiar');
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(CODIGO);
  });

  test('o passo do código não tem violações serious/critical no axe', async ({ page }) => {
    await page.route('**/api/auth/register', (route) =>
      route.fulfill({ status: 201, json: cadastrado, headers: sessao }),
    );
    await page.goto('/cadastro');
    await preencher(page);
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await expect(page.getByTestId('recovery-code')).toBeVisible();
    await page.waitForTimeout(1200);
    expect(await axeGraves(page)).toEqual([]);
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
      await route.fulfill({ status: 201, json: cadastrado, headers: sessao });
    });
    await page.goto('/cadastro');
    await preencher(page);
    const botao = page.getByRole('button', { name: 'Criar conta' });
    await botao.dblclick();
    await expect(botao).toBeDisabled();
    await expect(page.getByTestId('recovery-code')).toHaveText(CODIGO);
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
    await expect(page.getByLabel('E-mail')).toBeFocused();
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

test.describe('recuperar senha (/recuperar-senha)', () => {
  async function preencher(page: Page, codigo = 'abcd efgh jkmn') {
    await page.getByLabel('E-mail').fill(' Ada@Exemplo.com ');
    await page.getByLabel('Código de recuperação').fill(codigo);
    await page.getByLabel('Nova senha').fill('senha-nova-123');
  }
  const enviar = (page: Page) => page.getByRole('button', { name: 'Alterar senha' }).click();

  test('o link do login abre /recuperar-senha', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Esqueci a senha' }).click();
    await expect(page).toHaveURL('/recuperar-senha');
    await expect(page.getByRole('heading', { name: 'Recuperar acesso' })).toBeVisible();
  });

  test('200 mostra o novo código, leva ao login com o aviso e envia valores normalizados', async ({ page }) => {
    let corpo: unknown;
    await page.route('**/api/auth/password/recover', (route) => {
      corpo = route.request().postDataJSON();
      return route.fulfill({ status: 200, json: { recoveryCode: 'MNPQ-RSTV-WXYZ' } });
    });
    await page.goto('/recuperar-senha');
    await preencher(page);
    await enviar(page);
    await expect(page.getByRole('heading', { name: 'Guarde o novo código' })).toBeFocused();
    await expect(page.getByTestId('recovery-code')).toHaveText('MNPQ-RSTV-WXYZ');
    await expect(page.getByRole('button', { name: 'Continuar' })).toBeDisabled();
    await page.getByLabel('Guardei o código').check();
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page).toHaveURL('/login?recuperada=1');
    await expect(page.locator('[role="alert"][data-tone="ok"]')).toContainText(
      'Senha alterada. Entre com a nova senha.',
    );
    expect(corpo).toEqual({
      email: 'ada@exemplo.com',
      recoveryCode: 'ABCD-EFGH-JKMN',
      newPassword: 'senha-nova-123',
    });
  });

  test('só recuperada=1 mostra o aviso', async ({ page }) => {
    await page.goto('/login?recuperada=2');
    await expect(page.getByLabel('E-mail')).toBeVisible();
    await expect(page.locator('[role="alert"][data-tone]')).toHaveCount(0);
  });

  test('422 INVALID_RECOVERY mostra o alerta', async ({ page }) => {
    await page.route('**/api/auth/password/recover', (route) =>
      route.fulfill({
        status: 422,
        json: { error: { code: 'INVALID_RECOVERY', message: 'x' } },
      }),
    );
    await page.goto('/recuperar-senha');
    await preencher(page);
    await enviar(page);
    await expect(page.locator('[role="alert"][data-tone]')).toContainText(
      'E-mail ou código de recuperação incorretos.',
    );
  });

  test('429 pede para esperar', async ({ page }) => {
    await page.route('**/api/auth/password/recover', (route) =>
      route.fulfill({
        status: 429,
        json: { error: { code: 'TOO_MANY_REQUESTS', message: 'x' } },
      }),
    );
    await page.goto('/recuperar-senha');
    await preencher(page);
    await enviar(page);
    await expect(page.locator('[role="alert"][data-tone]')).toContainText('Muitas tentativas');
  });

  test('código inválido mostra o erro do campo e não chama a API', async ({ page }) => {
    let chamadas = 0;
    await page.route('**/api/auth/password/recover', (route) => {
      chamadas += 1;
      return route.fulfill({ status: 200, json: { recoveryCode: CODIGO } });
    });
    await page.goto('/recuperar-senha');
    await preencher(page, 'ABCD-EFGH-JKMU');
    await enviar(page);
    await expect(
      page.getByText('Informe o código de 12 caracteres (XXXX-XXXX-XXXX).'),
    ).toBeVisible();
    expect(chamadas).toBe(0);
  });

  test('o passo do novo código não tem violações serious/critical no axe', async ({ page }) => {
    await page.route('**/api/auth/password/recover', (route) =>
      route.fulfill({ status: 200, json: { recoveryCode: CODIGO } }),
    );
    await page.goto('/recuperar-senha');
    await preencher(page);
    await enviar(page);
    await expect(page.getByTestId('recovery-code')).toBeVisible();
    await page.waitForTimeout(1200);
    expect(await axeGraves(page)).toEqual([]);
  });

  test('o campo do código tem os atributos de entrada', async ({ page }) => {
    await page.goto('/recuperar-senha');
    const campo = page.getByLabel('Código de recuperação');
    await expect(campo).toHaveAttribute('autocomplete', 'one-time-code');
    await expect(campo).toHaveAttribute('autocapitalize', 'characters');
    await expect(campo).toHaveAttribute('inputmode', 'text');
    await expect(page.getByText('O código que você guardou ao criar a conta.')).toBeVisible();
  });

  test('não tem violações serious/critical no axe', async ({ page }) => {
    await page.goto('/recuperar-senha');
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
