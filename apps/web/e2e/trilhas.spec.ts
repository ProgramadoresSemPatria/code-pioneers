// Smoke das trilhas AI Engineer e Data Engineer na stack REAL: matrícula, módulos e aulas, uma aula com todas as
// seções e o enunciado do prático daquela trilha. Textos lidos de content/ e de @cp/shared, nunca copiados à mão.
import { CHALLENGE_SECTIONS, LESSON_SECTIONS } from '@cp/shared/content';
import { challengeTitle, loadTrail } from './support/content.mjs';
import { checkA11y, enroll, expect, newStudent, register, test } from './support/stack';

// Seções que a api corta do texto da aula (lessons.service.ts): o resumo é o gabarito da checagem e nunca vai ao
// navegador; "Explique com suas palavras" vira o painel da checagem, que aparece depois de "Marcar como lida".
const SUMMARY = 'Resumo para a IA';
const EXPLAIN = 'Explique com suas palavras';

for (const slug of ['ai-engineer', 'data-engineer']) {
  test(`smoke da trilha ${slug}`, async ({ page }, testInfo) => {
    const student = newStudent(testInfo);
    test.setTimeout(2 * 60_000);
    const trail = loadTrail(slug);

    await test.step('matrícula e painel com 2 módulos de 3 aulas', async () => {
      await register(page, student);
      await enroll(page, trail.name);
      expect(trail.modules).toHaveLength(2);
      for (const mod of trail.modules) {
        expect(mod.lessons).toHaveLength(3);
        const region = page.getByRole('region', { name: mod.title });
        await expect(region.getByRole('listitem')).toHaveCount(3);
        for (const lesson of mod.lessons)
          await expect(region.getByText(lesson.title, { exact: true })).toBeVisible();
      }
      await checkA11y(page, `painel-${slug}`);
    });

    await test.step('a primeira aula mostra todas as seções', async () => {
      expect(LESSON_SECTIONS).toContain(SUMMARY);
      expect(LESSON_SECTIONS).toContain(EXPLAIN);
      const [mod] = trail.modules;
      const [lesson] = mod!.lessons;
      await page
        .getByRole('region', { name: mod!.title })
        .getByRole('link', { name: lesson!.title })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: lesson!.title })).toBeVisible();

      for (const section of LESSON_SECTIONS.filter((s) => s !== SUMMARY && s !== EXPLAIN)) {
        await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible();
      }
      await expect(page.getByRole('heading', { name: SUMMARY })).toHaveCount(0);
      await checkA11y(page, `aula-${slug}`);

      await page.getByRole('button', { name: 'Marcar como lida' }).click();
      await expect(page.getByRole('heading', { name: EXPLAIN, exact: true })).toBeVisible();
      await expect(page.getByRole('textbox', { name: EXPLAIN })).toBeVisible();
    });

    await test.step('a página do prático mostra o enunciado da trilha', async () => {
      // Antes da prova não há link para o prático no painel; o enunciado fica aberto para leitura (P21).
      await page.goto('/avaliacao/pratico');
      await expect(
        page.getByRole('heading', { name: challengeTitle(slug), exact: true }),
      ).toBeVisible();
      for (const section of CHALLENGE_SECTIONS) {
        await expect(
          page.getByRole('heading', { name: section, exact: true }).first(),
        ).toBeVisible();
      }
      await checkA11y(page, `pratico-${slug}`);
    });
  });
}
