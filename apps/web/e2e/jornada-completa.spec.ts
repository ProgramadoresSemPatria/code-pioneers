// Jornada completa na stack REAL (api, jobs, Postgres, Redis; só a IA é mock e o GitHub é falso), nos 3 viewports.
// Cadastro → Full Stack → 6 aulas com checagem → prova → prático → entrevista → resultado → liberação → /verify.
import { FAKE_REPO_URL } from './support/fake-github.mjs';
import { loadAnswerKey, loadTrail, mockComprehensionLevel } from './support/content.mjs';
import { checkA11y, enroll, expect, newStudent, register, rotateIp, test } from './support/stack';

const SLUG = 'full-stack-engineer';
const trail = loadTrail(SLUG);
const answerKey = loadAnswerKey(SLUG);
// Espera de etapas assíncronas (fila + job da IA mock): segundos na prática, com folga para máquina lenta.
const AI = { timeout: 60_000 };

test('jornada completa: do cadastro ao certificado verificado', async ({ page }, testInfo) => {
  const student = newStudent(testInfo);
  test.setTimeout(8 * 60_000);

  await test.step('1. cadastro de aluno novo', async () => {
    await register(page, student);
  });

  await test.step(`2. matrícula na trilha ${trail.name}`, async () => {
    await enroll(page, trail.name);
    await checkA11y(page, 'painel');
  });

  await test.step('3. aulas concluídas com checagem de entendimento', async () => {
    const level = mockComprehensionLevel();
    for (const mod of trail.modules) {
      // IP novo por módulo: cada contador do throttle fica com no máximo 3 das 6 checagens por minuto.
      await rotateIp(page, `modulo-${mod.title}`);
      for (const lesson of mod.lessons) {
        const region = page.getByRole('region', { name: mod.title });
        await region.getByRole('link', { name: lesson.title }).click();
        await expect(page.getByRole('heading', { level: 1, name: lesson.title })).toBeVisible();
        await checkA11y(page, `aula-${lesson.key}`);

        await page.getByRole('button', { name: 'Marcar como lida' }).click();
        const campo = page.getByRole('textbox', { name: 'Explique com suas palavras' });
        await campo.fill(
          `Na aula "${lesson.title}" aprendi a ideia central e por que ela importa: ` +
            'explico o conceito com um exemplo meu e cito uma armadilha comum que eu evitaria no código.',
        );
        await page.getByRole('button', { name: 'Enviar explicação' }).click();
        await expect(page.getByText(`Nível ${level}`, { exact: true })).toBeVisible(AI);
        await checkA11y(page, `aula-${lesson.key}-checagem`);

        await page
          .getByRole('navigation', { name: 'Navegação' })
          .getByRole('link', { name: 'Voltar ao painel' })
          .click();
        await expect(page.getByRole('heading', { level: 1, name: trail.name })).toBeVisible();
      }
    }
    const total = trail.modules.reduce((n, m) => n + m.lessons.length, 0);
    await expect(page.getByRole('progressbar', { name: 'Progresso nas aulas' })).toHaveAttribute(
      'aria-valuenow',
      String(total),
    );
  });

  await test.step('4. prova: lê a variante exibida e responde certo', async () => {
    await page.getByRole('link', { name: 'Iniciar prova' }).click();
    await expect(page.getByRole('button', { name: 'Começar a prova' })).toBeVisible();
    await checkA11y(page, 'prova-inicio');
    await page.getByRole('button', { name: 'Começar a prova' }).click();

    const total = 10;
    for (let i = 1; i <= total; i += 1) {
      await expect(page.getByRole('heading', { name: `Questão ${i} de ${total}` })).toBeVisible();
      // O enunciado e as alternativas aparecem com o texto do questoes.json (só a ordem das alternativas muda).
      const statement = (await page.locator('legend').textContent())?.trim() ?? '';
      const key = answerKey.find((q) => q.statement.trim() === statement);
      expect(
        key,
        `questão exibida fora do questoes.json: "${statement.slice(0, 80)}"`,
      ).toBeDefined();
      await page.getByRole('radio', { name: key!.correctOption, exact: true }).check();
      if (i === 1) await checkA11y(page, 'prova-questao');
      await page
        .getByRole('button', { name: i === total ? 'Revisar respostas' : 'Próxima' })
        .click();
    }

    await expect(page.getByRole('heading', { name: 'Revise antes de enviar' })).toBeVisible();
    await checkA11y(page, 'prova-revisao');
    await page.getByRole('button', { name: 'Enviar prova' }).click();
    await page.getByRole('button', { name: 'Confirmar envio' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: `Você acertou ${total} de ${total}` }),
    ).toBeVisible();
    await checkA11y(page, 'prova-resultado');
  });

  await test.step('5. desafio prático com o repositório de exemplo', async () => {
    await page.getByRole('link', { name: 'Ir para o desafio prático' }).click();
    const url = page.getByLabel('URL do repositório');
    await expect(url).toBeVisible();
    await checkA11y(page, 'pratico');
    await url.fill(FAKE_REPO_URL);
    await page.getByRole('button', { name: 'Enviar desafio' }).click();
    await expect(page.getByRole('heading', { name: 'Rubrica' })).toBeVisible(AI);
    await expect(page.getByRole('heading', { name: 'Habilidades demonstradas' })).toBeVisible();
    await checkA11y(page, 'pratico-avaliado');
  });

  await test.step('6. entrevista com 5 turnos', async () => {
    await page.getByRole('link', { name: 'Continuar para a entrevista' }).click();
    await expect(page.getByRole('button', { name: 'Iniciar entrevista' })).toBeVisible();
    await checkA11y(page, 'entrevista-inicio');
    await page.getByRole('button', { name: 'Iniciar entrevista' }).click();

    const resposta = page.getByRole('textbox', { name: 'Sua resposta' });
    for (let n = 1; n <= 5; n += 1) {
      await expect(page.getByText(`Pergunta ${n} de 5`, { exact: true })).toBeVisible(AI);
      await expect(resposta).toBeEnabled(AI);
      if (n === 1) await checkA11y(page, 'entrevista-pergunta');
      await resposta.fill(
        `Resposta ${n}: escolhi assim por causa do código que entreguei; considerei a alternativa e o custo de cada uma.`,
      );
      await page.getByRole('button', { name: 'Enviar resposta' }).click();
    }
    await expect(page.getByText('Entrevista concluída.', { exact: true })).toBeVisible(AI);
    await checkA11y(page, 'entrevista-fim');
  });

  let releaseLink = '';
  let releaseCode = '';
  await test.step('7. finaliza e vê a nota final', async () => {
    await page.getByRole('link', { name: 'Ver resultado' }).click();
    await expect(
      page.getByRole('heading', { name: 'Pronto para ver seu resultado' }),
    ).toBeVisible();
    await checkA11y(page, 'resultado-antes');
    await page
      .getByLabel('Autorizo mostrar trechos da entrevista na página de verificação')
      .check();
    await page.getByRole('button', { name: 'Ver meu resultado' }).click();
    await expect(page.getByText('Resultado final', { exact: true })).toBeVisible(AI);
    await expect(page.getByText(/^Nota total/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Nota por etapa' })).toBeVisible();
  });

  await test.step('8. link e código de liberação aparecem', async () => {
    await expect(page.getByText(/^Guarde: o código só aparece agora/)).toBeVisible();
    const valueAfter = (label: string) =>
      page.getByText(label, { exact: true }).locator('xpath=following-sibling::p[1]');
    releaseLink = ((await valueAfter('Link').textContent()) ?? '').trim();
    releaseCode = ((await valueAfter('Código').textContent()) ?? '').trim();
    // O token vai no fragmento (ADR 0029): nunca chega ao servidor nem aos logs.
    expect(releaseLink).toMatch(/\/certificado\/liberar#.+/);
    expect(releaseCode.length).toBeGreaterThan(0);
    await checkA11y(page, 'resultado-liberacao');
  });

  await test.step('9. abre o link, digita o código e vê o certificado verificado', async () => {
    // Abrir o link copiado é o único passo por URL: é o que o aluno faz com o link que guardou.
    await page.goto(releaseLink);
    const campo = page.getByLabel('Código de liberação');
    await expect(campo).toBeVisible();
    await checkA11y(page, 'liberar');
    await campo.fill(releaseCode);
    await page.getByRole('button', { name: 'Liberar certificado' }).click();

    await expect(page).toHaveURL(/\/verify\/[^/]+$/, AI);
    // O selo é "✓ Válido" (o ✓ é aria-hidden); data-testid="seal" já existe no código da página.
    await expect(page.getByTestId('seal')).toHaveText(/Válido$/);
    await expect(page.getByText(/^Assinatura verificada no seu navegador/)).toBeVisible(AI);
    await checkA11y(page, 'verify');
  });
});
