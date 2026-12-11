import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.describe('home (/)', () => {
  test('mostra o título principal', async ({ page }) => {
    await page.goto('/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Prove o que você sabe.' }),
    ).toBeVisible();
  });

  test('não tem violações serious/critical no axe', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // Espera a entrada escalonada terminar para o axe medir as cores finais.
    await page.waitForTimeout(1200);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const graves = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(graves.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });

  test('com reduced motion, o título aparece direto (opacity 1)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const h1 = page.getByRole('heading', { level: 1, name: 'Prove o que você sabe.' });
    await expect(h1).toBeVisible();
    const opacity = await h1.evaluate((el) => getComputedStyle(el).opacity);
    expect(opacity).toBe('1');
  });

  test('sem scroll horizontal e com alvos de toque >= 44px', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    for (const name of ['Criar conta', 'Entrar']) {
      const box = await page.getByRole('link', { name, exact: true }).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });

  test('modo quieto (data-motion=quiet no <html>) desliga entrada e brilho', async ({ page }) => {
    await page.goto('/');
    // Setado depois da hidratação: o React remove no hydrate um atributo de <html> que o
    // servidor não renderizou. Na P21 o atributo deve vir do próprio layout (SSR).
    await page.evaluate(() => {
      document.documentElement.dataset.motion = 'quiet';
    });
    const h1 = page.getByRole('heading', { level: 1, name: 'Prove o que você sabe.' });
    await expect(h1).toBeVisible();
    expect(await h1.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    const glow = page.locator('.cp-glow');
    await expect(glow).toHaveCount(1);
    expect(await glow.evaluate((el) => getComputedStyle(el).display)).toBe('none');
  });
});
