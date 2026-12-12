import { expect, test } from '@playwright/test';
import { comSessao, expectSemViolacoes, mockTrilhas, TRILHAS } from './fixtures/aprendizagem';

test.describe('/trilhas', () => {
  test.beforeEach(async ({ page }) => {
    await comSessao(page);
    await mockTrilhas(page);
  });

  test('mostra 3 cartões com o nome de cada trilha', async ({ page }) => {
    await page.goto('/trilhas');
    await expect(page.getByRole('article')).toHaveCount(3);
    for (const t of TRILHAS) {
      await expect(page.getByRole('article').filter({ hasText: t.name })).toBeVisible();
    }
  });

  test('Escolher abre o diálogo; Cancelar fecha sem requisição', async ({ page }) => {
    let posts = 0;
    await page.route('**/api/enrollments', (route) => {
      posts += 1;
      return route.fulfill({ status: 201, json: { id: 'e1', status: 'IN_PROGRESS' } });
    });
    await page.goto('/trilhas');
    const escolher = page.getByRole('button', { name: /Escolher/ }).first();
    await escolher.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Você só pode cursar uma trilha. Confirmar?');
    await dialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(dialog).toBeHidden();
    await expect(escolher).toBeFocused();
    expect(posts).toBe(0);
  });

  test('confirmar envia { trailSlug } e vai para /painel', async ({ page }) => {
    let corpo: unknown;
    await page.route('**/api/enrollments', (route) => {
      corpo = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: { id: 'e1', status: 'IN_PROGRESS' } });
    });
    await page.goto('/trilhas');
    await page.getByRole('article').filter({ hasText: 'AI Engineer' }).getByRole('button', { name: /Escolher/ }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click();
    await expect(page).toHaveURL('/painel');
    expect(corpo).toEqual({ trailSlug: 'ai-engineer' });
  });

  test('409 ACTIVE_ENROLLMENT mostra aviso e link para o painel', async ({ page }) => {
    await page.route('**/api/enrollments', (route) =>
      route.fulfill({ status: 409, json: { error: { code: 'ACTIVE_ENROLLMENT', message: 'x' } } }),
    );
    await page.goto('/trilhas');
    await page.getByRole('button', { name: /Escolher/ }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('Você já tem uma trilha ativa')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ir para o painel' })).toHaveAttribute('href', '/painel');
  });

  test('outro erro mostra alerta genérico', async ({ page }) => {
    await page.route('**/api/enrollments', (route) =>
      route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'x' } } }),
    );
    await page.goto('/trilhas');
    await page.getByRole('button', { name: /Escolher/ }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click();
    await expect(page.getByText('Não foi possível matricular. Tente de novo.')).toBeVisible();
  });

  test('[FR 1] duplo clique em Confirmar envia 1 POST', async ({ page }) => {
    let posts = 0;
    await page.route('**/api/enrollments', async (route) => {
      posts += 1;
      await new Promise((r) => setTimeout(r, 300));
      await route.fulfill({ status: 201, json: { id: 'e1', status: 'IN_PROGRESS' } });
    });
    await page.goto('/trilhas');
    await page.getByRole('button', { name: /Escolher/ }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).dblclick();
    await expect(page).toHaveURL('/painel');
    expect(posts).toBe(1);
  });

  test('axe sem violações com o diálogo aberto', async ({ page }) => {
    await page.goto('/trilhas');
    await expect(page.getByRole('article')).toHaveCount(3);
    await page.waitForTimeout(1200);
    await expectSemViolacoes(page);
    await page.getByRole('button', { name: /Escolher/ }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectSemViolacoes(page);
  });
});
