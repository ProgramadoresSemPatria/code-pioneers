import { expect, test } from '@playwright/test';
import { expectSemViolacoes } from './fixtures/aprendizagem';

test('movimento reduzido: botão em carregamento mantém o rótulo visível e sem spinner', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let liberar: () => void = () => undefined;
  const aguarda = new Promise<void>((r) => {
    liberar = r;
  });
  await page.route('**/api/auth/register', async (route) => {
    await aguarda;
    await route.fulfill({
      status: 409,
      json: { error: { code: 'EMAIL_TAKEN', message: 'e-mail em uso' } },
    });
  });
  await page.goto('/cadastro');
  await page.getByLabel('Nome').fill('Ada Lovelace');
  await page.getByLabel('E-mail').fill('ada@exemplo.com');
  await page.getByLabel('Senha').fill('senha-forte-1');
  const botao = page.getByRole('button', { name: 'Criar conta' });
  await botao.click();

  await expect(botao).toHaveAttribute('aria-busy', 'true');
  await expect(botao).toBeDisabled();
  await expect(botao.locator('.cp-btn-label')).toHaveCSS('opacity', '1');
  await expect(botao.locator('.cp-btn-label')).toBeVisible();
  const spinner = await botao.evaluate((el) => getComputedStyle(el, '::after').display);
  expect(spinner).toBe('none');

  liberar();
  await expect(botao).not.toHaveAttribute('aria-busy', 'true');
});

test('movimento reduzido: botão ocupado tem pista estática (reticências e cursor progress), sem animação; axe limpo', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let liberar: () => void = () => undefined;
  const aguarda = new Promise<void>((r) => {
    liberar = r;
  });
  await page.route('**/api/auth/register', async (route) => {
    await aguarda;
    await route.fulfill({
      status: 409,
      json: { error: { code: 'EMAIL_TAKEN', message: 'e-mail em uso' } },
    });
  });
  await page.goto('/cadastro');
  await page.getByLabel('Nome').fill('Ada Lovelace');
  await page.getByLabel('E-mail').fill('ada@exemplo.com');
  await page.getByLabel('Senha').fill('senha-forte-1');
  const botao = page.getByRole('button', { name: 'Criar conta' });
  await botao.click();

  await expect(botao).toHaveAttribute('aria-busy', 'true');
  await expect(botao).toHaveCSS('cursor', 'progress');
  const dica = await botao
    .locator('.cp-btn-label')
    .evaluate((el) => getComputedStyle(el, '::after').content);
  expect(dica).toMatch(/^"…"/);
  const animacao = await botao
    .locator('.cp-btn-label')
    .evaluate((el) => getComputedStyle(el, '::after').animationName);
  expect(animacao).toBe('none');
  await expectSemViolacoes(page);

  liberar();
  await expect(botao).not.toHaveAttribute('aria-busy', 'true');
  await expect(botao).toHaveCSS('cursor', 'pointer');
  const depois = await botao
    .locator('.cp-btn-label')
    .evaluate((el) => getComputedStyle(el, '::after').content);
  expect(['none', 'normal']).toContain(depois);
});
