import { expect, test, type Page } from '@playwright/test';
import {
  comSessao,
  expectSemViolacoes,
  INTERVIEW_ID,
  mockDesafio,
  mockEntrevista,
  mockOverviewAv,
  mockPratico,
  mockProva,
  overviewAv,
  PRACTICAL_ID,
  provaConcluida,
  PROVA,
  REPO,
  revisaoPratico,
  EXAM_ID,
} from './fixtures/avaliacao';

const PROVA_ABERTA = { id: EXAM_ID, status: 'IN_PROGRESS' as const, score: null };
const PROVA_OK = { id: EXAM_ID, status: 'COMPLETED' as const, score: 14 };
const PRATICO_OK = { id: PRACTICAL_ID, status: 'COMPLETED' as const, score: 24 };

test.beforeEach(async ({ page }) => {
  await comSessao(page);
});

/** Responde a questão exibida escolhendo a alternativa `idx` e avança. */
async function responder(page: Page, n: number, idx: number) {
  await expect(page.getByRole('heading', { level: 2, name: new RegExp(`Questão ${n} de 10`) })).toBeVisible();
  await page.getByRole('radio').nth(idx).check();
  await page.getByRole('button', { name: n === 10 ? 'Revisar respostas' : 'Próxima' }).click();
}

test.describe('/avaliacao/prova', () => {
  test('envia as respostas na ordem exibida e mostra o resultado', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({}));
    const prova = await mockProva(page);
    await page.goto('/avaliacao/prova');
    await page.getByRole('button', { name: 'Começar a prova' }).click();
    for (let n = 1; n <= 10; n++) await responder(page, n, n % 4);

    await expect(page.getByRole('heading', { name: 'Revise antes de enviar' })).toBeVisible();
    await page.getByRole('button', { name: 'Enviar prova' }).click();
    await page.getByRole('button', { name: 'Confirmar envio' }).click();

    await expect(page.getByText('Você acertou 7 de 10')).toBeVisible();
    await expect(page.getByRole('link', { name: /Ir para o desafio prático/ })).toHaveAttribute('href', '/avaliacao/pratico');

    expect(prova.submits).toHaveLength(1);
    const { answers } = prova.submits[0] as { answers: { questionId: string; optionIndex: number; timeSpentMs: number }[] };
    expect(answers.map((a) => a.questionId)).toEqual(PROVA.questions.map((q) => q.questionId));
    expect(answers.map((a) => a.optionIndex)).toEqual(Array.from({ length: 10 }, (_, i) => (i + 1) % 4));
    for (const a of answers) expect(a.timeSpentMs).toBeGreaterThanOrEqual(0);
  });

  test('acumula o tempo da questão quando o aluno volta a ela', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({}));
    const prova = await mockProva(page);
    await page.goto('/avaliacao/prova');
    await page.getByRole('button', { name: 'Começar a prova' }).click();
    await page.getByRole('radio').first().check();
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Próxima' }).click();
    await page.getByRole('button', { name: 'Anterior' }).click();
    await page.waitForTimeout(600);
    for (let n = 1; n <= 10; n++) await responder(page, n, 0);
    await page.getByRole('button', { name: 'Enviar prova' }).click();
    await page.getByRole('button', { name: 'Confirmar envio' }).click();
    await expect(page.getByText('Você acertou 7 de 10')).toBeVisible();
    const { answers } = prova.submits[0] as { answers: { timeSpentMs: number }[] };
    expect(answers[0]!.timeSpentMs).toBeGreaterThanOrEqual(1100);
  });

  test('duplo clique em Confirmar envio gera 1 requisição', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({}));
    const prova = await mockProva(page, { submitDelayMs: 400 });
    await page.goto('/avaliacao/prova');
    await page.getByRole('button', { name: 'Começar a prova' }).click();
    for (let n = 1; n <= 10; n++) await responder(page, n, 0);
    await page.getByRole('button', { name: 'Enviar prova' }).click();
    await page.getByRole('button', { name: 'Confirmar envio' }).dblclick();
    await expect(page.getByText('Você acertou 7 de 10')).toBeVisible();
    expect(prova.submits).toHaveLength(1);
  });

  test('não deixa enviar com questões em branco', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({}));
    await mockProva(page);
    await page.goto('/avaliacao/prova');
    await page.getByRole('button', { name: 'Começar a prova' }).click();
    for (let n = 1; n <= 10; n++) {
      if (n !== 3) await page.getByRole('radio').first().check();
      await page.getByRole('button', { name: n === 10 ? 'Revisar respostas' : 'Próxima' }).click();
    }
    await expect(page.getByText('1 questão sem resposta')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar prova' })).toBeDisabled();
    await page.getByRole('button', { name: /Questão 3/ }).click();
    await expect(page.getByRole('heading', { level: 2, name: /Questão 3 de 10/ })).toBeVisible();
  });

  test('prova já concluída mostra a nota sem reiniciar', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK }));
    let starts = 0;
    await page.route('**/api/assessments/exam/start', (route) => {
      starts += 1;
      return route.fulfill({ status: 409, json: { error: { code: 'ALREADY_SUBMITTED', message: 'x' } } });
    });
    await page.route(`**/api/assessments/${EXAM_ID}`, (route) => route.fulfill({ status: 200, json: provaConcluida() }));
    await page.goto('/avaliacao/prova');
    await expect(page.getByText('Você acertou 7 de 10')).toBeVisible();
    await expect(page.getByRole('link', { name: /Ir para o desafio prático/ })).toBeVisible();
    expect(starts).toBe(0);
  });

  test('axe: início, questão, revisão e resultado', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({}));
    await mockProva(page);
    await page.goto('/avaliacao/prova');
    await expect(page.getByRole('button', { name: 'Começar a prova' })).toBeVisible();
    await page.waitForTimeout(900);
    await expectSemViolacoes(page);
    await page.getByRole('button', { name: 'Começar a prova' }).click();
    await expect(page.getByRole('radio')).toHaveCount(4);
    await expectSemViolacoes(page);
    for (let n = 1; n <= 10; n++) await responder(page, n, 1);
    await expect(page.getByRole('heading', { name: 'Revise antes de enviar' })).toBeVisible();
    await expectSemViolacoes(page);
    await page.getByRole('button', { name: 'Enviar prova' }).click();
    await expect(page.getByRole('button', { name: 'Confirmar envio' })).toBeVisible();
    await expectSemViolacoes(page);
    await page.getByRole('button', { name: 'Confirmar envio' }).click();
    await expect(page.getByText('Você acertou 7 de 10')).toBeVisible();
    await expectSemViolacoes(page);
  });

  test('sem scroll horizontal', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({}));
    await mockProva(page);
    await page.goto('/avaliacao/prova');
    await page.getByRole('button', { name: 'Começar a prova' }).click();
    await expect(page.getByRole('radio')).toHaveCount(4);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });

  test('prova em andamento (overview) permite continuar', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_ABERTA }));
    await mockProva(page);
    await page.goto('/avaliacao/prova');
    await expect(page.getByRole('button', { name: 'Continuar a prova' })).toBeVisible();
  });
});

test.describe('/avaliacao/pratico', () => {
  test.beforeEach(async ({ page }) => {
    await mockDesafio(page);
  });

  test('mostra o enunciado e as amostras como links de download', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK }));
    await page.goto('/avaliacao/pratico');
    await expect(page.getByRole('heading', { name: 'Desafio: API de tarefas' })).toBeVisible();
    const link = page.getByRole('link', { name: /contrato\.json/ });
    await expect(link).toHaveAttribute('href', '/api/trails/full-stack-engineer/challenge/amostras/contrato.json');
    await expect(link).toHaveAttribute('download', 'contrato.json');
  });

  test('URL do gitlab.com não chama a API e mostra erro acessível', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK }));
    const calls = await mockPratico(page);
    await page.goto('/avaliacao/pratico');
    const campo = page.getByLabel('URL do repositório');
    await campo.fill('https://gitlab.com/ada/calculadora');
    await page.getByRole('button', { name: 'Enviar desafio' }).click();
    await expect(campo).toHaveAttribute('aria-invalid', 'true');
    await expect(campo).toHaveAccessibleDescription(/GitHub/);
    await expect(page.getByText(/Use a URL de um repositório do GitHub/)).toBeVisible();
    expect(calls.post).toBe(0);
    await page.waitForTimeout(900);
    await expectSemViolacoes(page);
  });

  test('422 mostra "Repositório não encontrado ou privado"', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK }));
    const calls = await mockPratico(page, { post: { status: 422, code: 'REPO_INVALID' } });
    await page.goto('/avaliacao/pratico');
    await page.getByLabel('URL do repositório').fill(REPO);
    await page.getByRole('button', { name: 'Enviar desafio' }).click();
    await expect(page.getByText('Repositório não encontrado ou privado')).toBeVisible();
    expect(calls.post).toBe(1);
  });

  for (const [status, code, texto] of [
    [429, 'DAILY_LIMIT', /limite de envios do desafio de hoje/],
    [502, 'GITHUB_UNAVAILABLE', /consultar o GitHub/],
    [503, 'QUEUE_UNAVAILABLE', /iniciar a correção/],
    [409, 'EXAM_PENDING', /Conclua a prova/],
  ] as const) {
    test(`${status} ${code} tem mensagem própria`, async ({ page }) => {
      await mockOverviewAv(page, overviewAv({ exam: PROVA_OK }));
      await mockPratico(page, { post: { status, code } });
      await page.goto('/avaliacao/pratico');
      await page.getByLabel('URL do repositório').fill(REPO);
      await page.getByRole('button', { name: 'Enviar desafio' }).click();
      await expect(page.getByRole('alert').filter({ hasText: texto })).toBeVisible();
    });
  }

  test('sucesso: polling e depois rubrica, comentários e habilidades', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK }));
    const calls = await mockPratico(page);
    await page.goto('/avaliacao/pratico');
    await page.getByLabel('URL do repositório').fill(REPO);
    await page.getByRole('button', { name: 'Enviar desafio' }).click();
    await expect(page.getByText('A IA está avaliando o seu repositório…')).toBeVisible();

    const resultado = page.getByRole('region', { name: 'Resultado do desafio' });
    await expect(resultado.getByText('Arquitetura')).toBeVisible();
    await expect(resultado.getByText('4 de 5').first()).toBeVisible();
    await expect(resultado.getByText('Faltou validar a entrada das rotas.')).toBeVisible();
    await expect(resultado.getByText('Testes automatizados')).toBeVisible();
    await expect(page.getByRole('link', { name: /Continuar para a entrevista/ })).toHaveAttribute('href', '/avaliacao/entrevista');
    expect(calls.bodies).toEqual([{ repoUrl: REPO }]);
    expect(calls.get).toBeGreaterThanOrEqual(2);
    await expectSemViolacoes(page);
  });

  test('409 PRACTICAL_ALREADY_SUBMITTED retoma o envio existente', async ({ page }) => {
    let n = 0;
    await page.route('**/api/enrollments/me', (route) =>
      route.fulfill({
        status: 200,
        json: overviewAv({ exam: PROVA_OK, practical: n++ === 0 ? null : { id: PRACTICAL_ID, status: 'AWAITING_AI', score: null } }),
      }),
    );
    await mockPratico(page, { post: { status: 409, code: 'PRACTICAL_ALREADY_SUBMITTED' }, views: [revisaoPratico('COMPLETED')] });
    await page.goto('/avaliacao/pratico');
    await page.getByLabel('URL do repositório').fill(REPO);
    await page.getByRole('button', { name: 'Enviar desafio' }).click();
    await expect(page.getByRole('region', { name: 'Resultado do desafio' })).toBeVisible();
  });

  test('já concluído no painel: mostra o resultado direto', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK }));
    const calls = await mockPratico(page, { views: [revisaoPratico('COMPLETED')] });
    await page.goto('/avaliacao/pratico');
    await expect(page.getByRole('region', { name: 'Resultado do desafio' })).toBeVisible();
    await expect(page.getByLabel('URL do repositório')).toHaveCount(0);
    expect(calls.post).toBe(0);
  });

  test('FAILED_AI: Tentar de novo chama o retry e volta ao polling', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: { id: PRACTICAL_ID, status: 'FAILED_AI', score: null } }));
    const calls = await mockPratico(page, { views: [revisaoPratico('FAILED_AI'), revisaoPratico('AWAITING_AI'), revisaoPratico('COMPLETED')] });
    await page.goto('/avaliacao/pratico');
    await expect(page.getByText('Não conseguimos corrigir o seu repositório agora.')).toBeVisible();
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.getByRole('region', { name: 'Resultado do desafio' })).toBeVisible();
    expect(calls.retry).toBe(1);
  });

  test('FAILED_AI: mostra o formulário junto do retry e reenvia com outra URL', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: { id: PRACTICAL_ID, status: 'FAILED_AI', score: null } }));
    const calls = await mockPratico(page, { views: [revisaoPratico('FAILED_AI'), revisaoPratico('AWAITING_AI'), revisaoPratico('COMPLETED')] });
    await page.goto('/avaliacao/pratico');
    await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await expect(page.getByText('O repositório mudou, foi apagado ou ficou privado? Envie outra URL.')).toBeVisible();
    const outra = 'https://github.com/ada/outro-repo';
    await page.getByLabel('URL do repositório').fill(outra);
    await page.getByRole('button', { name: 'Enviar desafio' }).click();
    await expect(page.getByRole('region', { name: 'Resultado do desafio' })).toBeVisible();
    expect(calls.bodies).toEqual([{ repoUrl: outra }]);
    expect(calls.retry).toBe(0);
  });

  test('FAILED_AI: erro 422 no reenvio mantém o retry e mostra o motivo', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: { id: PRACTICAL_ID, status: 'FAILED_AI', score: null } }));
    const calls = await mockPratico(page, { post: { status: 422, code: 'REPO_INVALID' }, views: [revisaoPratico('FAILED_AI')] });
    await page.goto('/avaliacao/pratico');
    await page.getByLabel('URL do repositório').fill(REPO);
    await page.getByRole('button', { name: 'Enviar desafio' }).click();
    await expect(page.getByText('Repositório não encontrado ou privado')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await expect(page.getByLabel('URL do repositório')).toHaveValue(REPO);
    expect(calls.post).toBe(1);
  });

  test('axe: FAILED_AI com formulário e retry', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: { id: PRACTICAL_ID, status: 'FAILED_AI', score: null } }));
    await mockPratico(page, { views: [revisaoPratico('FAILED_AI')] });
    await page.goto('/avaliacao/pratico');
    await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await expect(page.getByLabel('URL do repositório')).toBeVisible();
    await page.waitForTimeout(900);
    await expectSemViolacoes(page);
  });

  test('axe: formulário', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK }));
    await page.goto('/avaliacao/pratico');
    await expect(page.getByLabel('URL do repositório')).toBeVisible();
    await page.waitForTimeout(900);
    await expectSemViolacoes(page);
  });

  test('sem a prova concluída, o formulário some e há link para a prova', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: null }));
    await page.goto('/avaliacao/pratico');
    await expect(page.getByRole('link', { name: /Ir para a prova/ })).toHaveAttribute('href', '/avaliacao/prova');
    await expect(page.getByLabel('URL do repositório')).toHaveCount(0);
  });
});

test.describe('/avaliacao/entrevista', () => {
  test('trava o campo enquanto espera, libera na pergunta seguinte e, na 5ª resposta, mostra "Ver resultado"', async ({ page }) => {
    test.setTimeout(90_000);
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK }));
    const estado = await mockEntrevista(page);
    await page.goto('/avaliacao/entrevista');
    await page.getByRole('button', { name: 'Iniciar entrevista' }).click();

    const campo = page.getByLabel('Sua resposta');
    await expect(page.getByText('Pergunta 1 de 5')).toBeVisible();
    await expect(campo).toBeEnabled();
    await expectSemViolacoes(page);

    for (let n = 1; n <= 5; n++) {
      await expect(page.getByText(`Pergunta ${n} de 5`)).toBeVisible();
      await expect(campo).toBeEnabled();
      await campo.fill(`Resposta número ${n}`);
      await page.getByRole('button', { name: 'Enviar resposta' }).click();
      await expect(campo).toBeDisabled();
      await expect(page.getByText('A IA está lendo sua resposta…')).toBeVisible();
      if (n === 1) await expectSemViolacoes(page);
    }

    await expect(page.getByRole('link', { name: 'Ver resultado' })).toHaveAttribute('href', '/resultado');
    await expect(campo).toHaveCount(0);
    expect(estado.posted).toEqual([1, 2, 3, 4, 5].map((n) => `Resposta número ${n}`));
    await expect(page.getByRole('log')).toContainText('Resposta número 3');
    await expectSemViolacoes(page);
  });

  test('202 sem corpo no turno não quebra o envio', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK, interview: { id: INTERVIEW_ID, status: 'IN_PROGRESS', score: null } }));
    const estado = await mockEntrevista(page, { emptyTurnBody: true, initialTurns: [{ turnNo: 1, speaker: 'AI', text: 'Pergunta 1: fale do arquivo.' }] });
    await page.goto('/avaliacao/entrevista');
    await page.getByLabel('Sua resposta').fill('Minha resposta');
    await page.getByRole('button', { name: 'Enviar resposta' }).click();
    await expect(page.getByText('Pergunta 2 de 5')).toBeVisible();
    await expect(page.getByText('Não foi possível enviar sua resposta')).toHaveCount(0);
    expect(estado.posted).toEqual(['Minha resposta']);
  });

  test('o histórico fica numa região aria-live', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK, interview: { id: INTERVIEW_ID, status: 'IN_PROGRESS', score: null } }));
    await mockEntrevista(page, { initialTurns: [{ turnNo: 1, speaker: 'AI', text: 'Pergunta 1: fale do arquivo.' }] });
    await page.goto('/avaliacao/entrevista');
    const log = page.getByRole('log');
    await expect(log).toHaveAttribute('aria-live', 'polite');
    await expect(log).toContainText('Pergunta 1: fale do arquivo.');
    await expect(page.getByText('Pergunta 1 de 5')).toBeVisible();
    await expect(page.getByLabel('Sua resposta')).toBeEnabled();
  });

  test('retoma uma entrevista que a IA ainda está lendo', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK, interview: { id: INTERVIEW_ID, status: 'AWAITING_AI', score: null } }));
    await mockEntrevista(page, {
      initialStatus: 'AWAITING_AI',
      initialTurns: [
        { turnNo: 1, speaker: 'AI', text: 'Pergunta 1' },
        { turnNo: 2, speaker: 'CANDIDATE', text: 'Minha resposta' },
      ],
    });
    await page.goto('/avaliacao/entrevista');
    await expect(page.getByText('A IA está lendo sua resposta…')).toBeVisible();
    await expect(page.getByLabel('Sua resposta')).toBeDisabled();
    await expect(page.getByLabel('Sua resposta')).toBeEnabled({ timeout: 10_000 });
  });

  test('entrevista concluída mostra o link para o resultado', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK, interview: { id: INTERVIEW_ID, status: 'COMPLETED', score: 28 } }));
    await mockEntrevista(page, { initialStatus: 'COMPLETED', initialTurns: [{ turnNo: 1, speaker: 'AI', text: 'P1' }, { turnNo: 2, speaker: 'CANDIDATE', text: 'R1' }] });
    await page.goto('/avaliacao/entrevista');
    await expect(page.getByRole('link', { name: 'Ver resultado' })).toBeVisible();
  });

  test('FAILED_AI mostra uma mensagem clara', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK, interview: { id: INTERVIEW_ID, status: 'FAILED_AI', score: null } }));
    await mockEntrevista(page, { initialStatus: 'FAILED_AI', initialTurns: [{ turnNo: 1, speaker: 'AI', text: 'P1' }, { turnNo: 2, speaker: 'CANDIDATE', text: 'R1' }] });
    await page.goto('/avaliacao/entrevista');
    await expect(page.getByRole('alert').filter({ hasText: 'Não conseguimos avaliar a sua resposta' })).toBeVisible();
  });

  test('FAILED_AI: Tentar de novo chama o retry e traz a próxima pergunta', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK, interview: { id: INTERVIEW_ID, status: 'FAILED_AI', score: null } }));
    const estado = await mockEntrevista(page, { initialStatus: 'FAILED_AI', initialTurns: [{ turnNo: 1, speaker: 'AI', text: 'Pergunta 1: fale.' }, { turnNo: 2, speaker: 'CANDIDATE', text: 'R1' }] });
    await page.goto('/avaliacao/entrevista');
    await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'volte ao painel' })).toHaveAttribute('href', '/painel');
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.getByText('Pergunta 2 de 5')).toBeVisible();
    await expect(page.getByLabel('Sua resposta')).toBeEnabled();
    expect(estado.retries).toBe(1);
  });

  test('503 no turno: a resposta salva fica no histórico, o campo esvazia e o retry funciona', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK, interview: { id: INTERVIEW_ID, status: 'IN_PROGRESS', score: null } }));
    const estado = await mockEntrevista(page, {
      turnFailure: { status: 503, code: 'QUEUE_UNAVAILABLE' },
      initialTurns: [{ turnNo: 1, speaker: 'AI', text: 'Pergunta 1: fale do arquivo.' }],
    });
    await page.goto('/avaliacao/entrevista');
    await page.getByLabel('Sua resposta').fill('Minha resposta salva');
    await page.getByRole('button', { name: 'Enviar resposta' }).click();
    await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await expect(page.getByRole('log')).toContainText('Minha resposta salva');
    await expect(page.getByLabel('Sua resposta')).toHaveCount(0);
    await expect(page.getByText('Não foi possível enviar sua resposta')).toHaveCount(0);
    await page.waitForTimeout(900);
    await expectSemViolacoes(page);
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.getByText('Pergunta 2 de 5')).toBeVisible();
    await expect(page.getByLabel('Sua resposta')).toHaveValue('');
    expect(estado.retries).toBe(1);
    expect(estado.posted).toEqual(['Minha resposta salva']);
  });

  test('503 no start: busca a entrevista no painel e oferece o retry', async ({ page }) => {
    const estado = await mockEntrevista(page, { startStatus: 503, startCode: 'QUEUE_UNAVAILABLE', startCreatesFailed: true });
    await page.route('**/api/enrollments/me', (route) =>
      route.fulfill({
        status: 200,
        json: overviewAv({
          exam: PROVA_OK,
          practical: PRATICO_OK,
          interview: estado.started > 0 ? { id: INTERVIEW_ID, status: 'FAILED_AI', score: null } : null,
        }),
      }),
    );
    await page.goto('/avaliacao/entrevista');
    await page.getByRole('button', { name: 'Iniciar entrevista' }).click();
    await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect(page.getByText('Pergunta 1 de 5')).toBeVisible();
    expect(estado.retries).toBe(1);
  });

  test('axe: FAILED_AI da entrevista com retry', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK, interview: { id: INTERVIEW_ID, status: 'FAILED_AI', score: null } }));
    await mockEntrevista(page, { initialStatus: 'FAILED_AI', initialTurns: [{ turnNo: 1, speaker: 'AI', text: 'P1' }, { turnNo: 2, speaker: 'CANDIDATE', text: 'R1' }] });
    await page.goto('/avaliacao/entrevista');
    await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
    await page.waitForTimeout(900);
    await expectSemViolacoes(page);
  });

  test('409 PRACTICAL_PENDING mostra o link para o prático', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK }));
    await mockEntrevista(page, { startStatus: 409, startCode: 'PRACTICAL_PENDING' });
    await page.goto('/avaliacao/entrevista');
    await page.getByRole('button', { name: 'Iniciar entrevista' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'Conclua o desafio prático' })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Conclua o desafio prático' }).getByRole('link', { name: /Ir para o desafio prático/ })).toHaveAttribute('href', '/avaliacao/pratico');
  });

  test('sem o prático concluído, não oferece iniciar', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK }));
    await page.goto('/avaliacao/entrevista');
    await expect(page.getByRole('link', { name: /Ir para o desafio prático/ })).toHaveAttribute('href', '/avaliacao/pratico');
    await expect(page.getByRole('button', { name: 'Iniciar entrevista' })).toHaveCount(0);
  });

  test('axe: início da entrevista', async ({ page }) => {
    await mockOverviewAv(page, overviewAv({ exam: PROVA_OK, practical: PRATICO_OK }));
    await page.goto('/avaliacao/entrevista');
    await expect(page.getByRole('button', { name: 'Iniciar entrevista' })).toBeVisible();
    await page.waitForTimeout(900);
    await expectSemViolacoes(page);
  });
});

test.describe('/painel: próxima etapa da avaliação', () => {
  const casos: [string, Parameters<typeof overviewAv>[0], string, string, string][] = [
    ['prova em andamento', { exam: PROVA_ABERTA }, 'Prova final', 'Continuar a prova', '/avaliacao/prova'],
    ['prova concluída', { exam: PROVA_OK }, 'Desafio prático', 'Ir para o desafio prático', '/avaliacao/pratico'],
    ['prático em correção', { exam: PROVA_OK, practical: { id: PRACTICAL_ID, status: 'FAILED_AI', score: null } }, 'Desafio prático', 'Continuar o desafio prático', '/avaliacao/pratico'],
    ['prático concluído', { exam: PROVA_OK, practical: PRATICO_OK }, 'Entrevista', 'Ir para a entrevista', '/avaliacao/entrevista'],
    ['entrevista concluída', { exam: PROVA_OK, practical: PRATICO_OK, interview: { id: INTERVIEW_ID, status: 'COMPLETED', score: 28 } }, 'Resultado', 'Ver resultado', '/resultado'],
  ];
  for (const [nome, o, heading, label, href] of casos) {
    test(nome, async ({ page }) => {
      await mockOverviewAv(page, overviewAv({ ...o, canStartExam: false }));
      await page.goto('/painel');
      await expect(page.getByRole('heading', { level: 2, name: heading, exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: label })).toHaveAttribute('href', href);
    });
  }
});

test('sem sessão, a API devolve 401 e o aluno vai para o login', async ({ page }) => {
  await page.route('**/api/enrollments/me', (route) =>
    route.fulfill({ status: 401, json: { error: { code: 'UNAUTHORIZED', message: 'x' } } }),
  );
  await page.goto('/avaliacao/prova');
  await expect(page).toHaveURL(/\/login\?next=%2Favaliacao%2Fprova/);
});
