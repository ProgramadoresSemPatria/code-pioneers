import { expect, test } from '@playwright/test';
import { comSessao, expectSemViolacoes } from './fixtures/aprendizagem';
import {
  APROVADO,
  CODIGO,
  contarFinalize,
  mockFinalize,
  mockMatricula,
  mockResult,
  mockSemMatricula,
  RELEASE,
  RELEASE_2,
  REPROVADO,
  resultView,
  TOKEN,
} from './fixtures/resultado';

test.beforeEach(async ({ page }) => {
  await comSessao(page);
});

test('sem matrícula ativa: mensagem amigável e links', async ({ page }) => {
  await mockMatricula(page, 'IN_PROGRESS');
  await page.goto('/resultado');
  await expect(page.getByRole('heading', { name: 'Nenhuma avaliação em andamento' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir para o painel' })).toHaveAttribute('href', '/painel');
  await expect(page.getByRole('link', { name: 'Ver trilhas' })).toHaveAttribute('href', '/trilhas');
});

test('ASSESSING: consentimento desmarcado por padrão e enviado no corpo do finalize', async ({ page }) => {
  await mockMatricula(page, 'ASSESSING');
  const calls = await mockFinalize(page, { ...APROVADO, release: RELEASE });
  await page.goto('/resultado');
  const box = page.getByLabel('Autorizo mostrar trechos da entrevista na página de verificação');
  await expect(box).not.toBeChecked();
  await box.check();
  await page.getByRole('button', { name: 'Ver meu resultado' }).click();
  await expect(page.getByRole('heading', { name: 'Aprovado' })).toBeVisible();
  expect(calls).toEqual([{ shareEvidence: true }]);
});

test('sem marcar a caixa envia shareEvidence false', async ({ page }) => {
  await mockMatricula(page, 'ASSESSING');
  const calls = await mockFinalize(page, { ...APROVADO, release: RELEASE });
  await page.goto('/resultado');
  await page.getByRole('button', { name: 'Ver meu resultado' }).click();
  await expect(page.getByRole('heading', { name: 'Aprovado' })).toBeVisible();
  expect(calls).toEqual([{ shareEvidence: false }]);
});

test('duplo clique em "Ver meu resultado" faz 1 requisição', async ({ page }) => {
  await mockMatricula(page, 'ASSESSING');
  const calls = await mockFinalize(page, { ...APROVADO, release: RELEASE }, 300);
  await page.goto('/resultado');
  await page.getByRole('button', { name: 'Ver meu resultado' }).dblclick();
  await expect(page.getByRole('heading', { name: 'Aprovado' })).toBeVisible();
  expect(calls).toHaveLength(1);
});

test('aprovado: nota, barras com mínimo, código, Copiar e aviso', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await mockMatricula(page, 'ASSESSING');
  await mockFinalize(page, { ...APROVADO, release: RELEASE });
  await page.goto('/resultado');
  await page.getByRole('button', { name: 'Ver meu resultado' }).click();

  await expect(page.getByText('82,5')).toBeVisible();
  const prova = page.getByRole('meter', { name: 'Prova' });
  await expect(prova).toHaveAttribute('aria-valuetext', '16 de 20, mínimo 10');
  await expect(page.getByText('mínimo 17,5')).toBeVisible();
  await expect(page.getByRole('meter')).toHaveCount(4);

  await expect(page.getByRole('heading', { name: 'Liberação do certificado' })).toBeVisible();
  await expect(page.getByText(RELEASE.code)).toBeVisible();
  await expect(page.getByText(RELEASE.url)).toBeVisible();
  await expect(page.getByText('Guarde: o código só aparece agora')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Liberar agora' })).toHaveAttribute('href', `/certificado/liberar/${TOKEN}`);

  await page.getByRole('button', { name: 'Copiar código' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Código copiado' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(RELEASE.code);
  await page.getByRole('button', { name: 'Copiar link' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Link copiado' })).toBeVisible();

  // Nada de link/código em storage ou na URL.
  const storage = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(storage).not.toContain(RELEASE.code);
  expect(page.url()).not.toContain(TOKEN);
});

test('recarga (APPROVED): sem código; "Gerar novo link e código" mostra o novo', async ({ page }) => {
  await mockMatricula(page, 'APPROVED');
  const calls = await contarFinalize(page);
  await mockResult(page, resultView(APROVADO, 'APPROVED'));
  let releases = 0;
  await page.route('**/api/enrollments/e1/release', (route) => {
    releases += 1;
    return route.fulfill({ status: 201, json: RELEASE_2 });
  });
  await page.goto('/resultado');
  await expect(page.getByText('82,5')).toBeVisible();
  expect(calls.n).toBe(0);
  await expect(page.getByText(RELEASE.code)).toHaveCount(0);
  await page.getByRole('button', { name: 'Gerar novo link e código' }).dblclick();
  await expect(page.getByText(RELEASE_2.code)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gerar novo link e código' })).toHaveCount(0);
  expect(releases).toBe(1);
});

test('CERTIFIED: mostra a nota e "Seu certificado já foi emitido"', async ({ page }) => {
  await mockMatricula(page, 'CERTIFIED');
  await mockResult(page, resultView(APROVADO, 'CERTIFIED'));
  await page.goto('/resultado');
  await expect(page.getByText('Seu certificado já foi emitido')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Gerar novo link e código' })).toHaveCount(0);
});

test('409 ENROLLMENT_NOT_APPROVED ao gerar novo vira "já foi emitido"', async ({ page }) => {
  await mockMatricula(page, 'APPROVED');
  await mockResult(page, resultView(APROVADO, 'APPROVED'), resultView(APROVADO, 'CERTIFIED', { code: CODIGO, status: 'VALID' }));
  await page.route('**/api/enrollments/e1/release', (route) =>
    route.fulfill({ status: 409, json: { error: { code: 'ENROLLMENT_NOT_APPROVED', message: 'x' } } }),
  );
  await page.goto('/resultado');
  await page.getByRole('button', { name: 'Gerar novo link e código' }).click();
  await expect(page.getByRole('heading', { name: 'Seu certificado' })).toBeVisible();
  await expect(page.getByText(CODIGO)).toBeVisible();
});

test('reprovado: só as etapas abaixo do mínimo e "Começar de novo"', async ({ page }) => {
  await mockMatricula(page, 'ASSESSING');
  await mockFinalize(page, REPROVADO);
  await page.goto('/resultado');
  await page.getByRole('button', { name: 'Ver meu resultado' }).click();
  await expect(page.getByRole('heading', { name: 'Desta vez não foi' })).toBeVisible();
  await expect(page.getByRole('meter')).toHaveCount(2);
  await expect(page.getByRole('meter', { name: 'Prova' })).toBeVisible();
  await expect(page.getByRole('meter', { name: 'Desafio prático' })).toBeVisible();
  await expect(page.getByRole('meter', { name: 'Entrevista' })).toHaveCount(0);
  await expect(page.getByText('8 de 20')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Começar de novo' })).toHaveAttribute('href', '/trilhas');
  await expect(page.getByText('Liberação do certificado')).toHaveCount(0);
});

test('erro do finalize mostra mensagem por code', async ({ page }) => {
  await mockMatricula(page, 'ASSESSING');
  await page.route('**/api/enrollments/e1/finalize', (route) =>
    route.fulfill({ status: 409, json: { error: { code: 'INVALID_TRANSITION', message: 'x' } } }),
  );
  await page.goto('/resultado');
  await page.getByRole('button', { name: 'Ver meu resultado' }).click();
  await expect(page.getByText(/ainda não está pronta/)).toBeVisible();
});

test('ASSESSMENTS_PENDING mostra a mensagem e o link para o painel', async ({ page }) => {
  await mockMatricula(page, 'ASSESSING');
  await page.route('**/api/enrollments/e1/finalize', (route) =>
    route.fulfill({ status: 409, json: { error: { code: 'ASSESSMENTS_PENDING', message: 'x' } } }),
  );
  await page.goto('/resultado');
  await page.getByRole('button', { name: 'Ver meu resultado' }).click();
  await expect(page.getByText(/Alguma etapa ainda não terminou/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Ir para o painel' })).toHaveAttribute('href', '/painel');
});

test('falha de rede no finalize mostra mensagem de erro', async ({ page }) => {
  await mockMatricula(page, 'ASSESSING');
  await page.route('**/api/enrollments/e1/finalize', (route) => route.abort());
  await page.goto('/resultado');
  await page.getByRole('button', { name: 'Ver meu resultado' }).click();
  await expect(page.getByText(/Sem conexão com o servidor/)).toBeVisible();
});

test('401 em /enrollments/me redireciona ao login com next', async ({ page }) => {
  await page.route('**/api/enrollments/me', (route) =>
    route.fulfill({ status: 401, json: { error: { code: 'UNAUTHORIZED', message: 'x' } } }),
  );
  await page.goto('/resultado');
  await expect(page).toHaveURL(/\/login\?next=%2Fresultado/);
});

test('URL de host externo: sem link nem "Liberar agora"; alerta e código continuam', async ({ page }) => {
  await mockMatricula(page, 'ASSESSING');
  await mockFinalize(page, {
    ...APROVADO,
    release: { ...RELEASE, url: `https://evil.example/certificado/liberar/${TOKEN}` },
  });
  await page.goto('/resultado');
  await page.getByRole('button', { name: 'Ver meu resultado' }).click();
  await expect(page.getByText(RELEASE.code)).toBeVisible();
  await expect(page.getByText('Não foi possível montar o link de liberação')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copiar código' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copiar link' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Liberar agora' })).toHaveCount(0);
  await expect(page.getByText('evil.example')).toHaveCount(0);
});

test.describe('aviso, foco e retry', () => {
  const AVISO = 'Gerar um novo par invalida o link e o código anteriores.';

  test('foco vai para o h1 após "Ver meu resultado" (aprovado)', async ({ page }) => {
    await mockMatricula(page, 'ASSESSING');
    await mockFinalize(page, { ...APROVADO, release: RELEASE });
    await page.goto('/resultado');
    await page.getByRole('button', { name: 'Ver meu resultado' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Aprovado' })).toBeFocused();
  });

  test('foco vai para o h1 após "Ver meu resultado" (reprovado)', async ({ page }) => {
    await mockMatricula(page, 'ASSESSING');
    await mockFinalize(page, REPROVADO);
    await page.goto('/resultado');
    await page.getByRole('button', { name: 'Ver meu resultado' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Desta vez não foi' })).toBeFocused();
  });

  test('carregamento APPROVED não rouba o foco', async ({ page }) => {
    await mockMatricula(page, 'APPROVED');
    await mockResult(page, resultView(APROVADO, 'APPROVED'));
    await page.goto('/resultado');
    const h1 = page.getByRole('heading', { level: 1, name: 'Aprovado' });
    await expect(h1).toBeVisible();
    await page.waitForTimeout(300);
    await expect(h1).not.toBeFocused();
  });

  test('foco vai para "Liberação do certificado" após gerar novo par; aviso de invalidação visível antes', async ({ page }) => {
    await mockMatricula(page, 'APPROVED');
    await mockResult(page, resultView(APROVADO, 'APPROVED'));
    await page.route('**/api/enrollments/e1/release', (route) => route.fulfill({ status: 201, json: RELEASE_2 }));
    await page.goto('/resultado');
    await expect(page.getByText(AVISO)).toBeVisible();
    await page.waitForTimeout(1200);
    await expectSemViolacoes(page);
    await page.getByRole('button', { name: 'Gerar novo link e código' }).click();
    await expect(page.getByText(RELEASE_2.code)).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Liberação do certificado' })).toBeFocused();
  });

  test('retry: 500 no GET mostra "Tentar de novo"; segundo GET mostra a nota e o botão some', async ({ page }) => {
    await mockMatricula(page, 'APPROVED');
    const finalize = await contarFinalize(page);
    const gets = await mockResult(page, 500, resultView(APROVADO, 'APPROVED'));
    await page.goto('/resultado');
    const retry = page.getByRole('button', { name: 'Tentar de novo' });
    await expect(retry).toBeVisible();
    await page.waitForTimeout(1200);
    await expectSemViolacoes(page);
    await retry.click();
    await expect(page.getByText('82,5')).toBeVisible();
    await expect(retry).toHaveCount(0);
    expect(gets.n).toBe(2);
    expect(finalize.n).toBe(0);
  });

  test('sem "Tentar de novo" em ASSESSING nem em ASSESSMENTS_PENDING', async ({ page }) => {
    await mockMatricula(page, 'ASSESSING');
    await page.route('**/api/enrollments/e1/finalize', (route) =>
      route.fulfill({ status: 409, json: { error: { code: 'ASSESSMENTS_PENDING', message: 'x' } } }),
    );
    await page.goto('/resultado');
    await page.getByRole('button', { name: 'Ver meu resultado' }).click();
    await expect(page.getByText(/Alguma etapa ainda não terminou/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Tentar de novo' })).toHaveCount(0);
  });
});

test.describe('resultado lido por GET', () => {
  test('reprovado ao recarregar (sem matrícula ativa): etapas abaixo do mínimo', async ({ page }) => {
    await mockSemMatricula(page);
    const finalize = await contarFinalize(page);
    await mockResult(page, resultView(REPROVADO, 'FAILED'));
    await page.goto('/resultado');
    await expect(page.getByRole('heading', { name: 'Desta vez não foi' })).toBeVisible();
    await expect(page.getByRole('meter')).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'Começar de novo' })).toHaveAttribute('href', '/trilhas');
    expect(finalize.n).toBe(0);
    await page.waitForTimeout(1200);
    await expectSemViolacoes(page);
  });

  test('CERTIFIED com código: seção, código, link de verificação e PDF', async ({ page }) => {
    await mockMatricula(page, 'CERTIFIED');
    await mockResult(page, resultView(APROVADO, 'CERTIFIED', { code: CODIGO, status: 'VALID' }));
    await page.goto('/resultado');
    await expect(page.getByRole('heading', { level: 2, name: 'Seu certificado' })).toBeVisible();
    await expect(page.getByText(CODIGO)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver certificado' })).toHaveAttribute('href', `/verify/${CODIGO}`);
    await expect(page.getByRole('link', { name: 'Baixar PDF' })).toHaveAttribute(
      'href',
      `/api/certificates/${CODIGO}/pdf`,
    );
    await expect(page.getByRole('button', { name: 'Gerar novo link e código' })).toHaveCount(0);
    await page.waitForTimeout(1200);
    await expectSemViolacoes(page);
  });

  test('CERTIFIED sem certificado (revogado): mensagem neutra, sem link', async ({ page }) => {
    await mockMatricula(page, 'CERTIFIED');
    await mockResult(page, resultView(APROVADO, 'CERTIFIED', null));
    await page.goto('/resultado');
    await expect(page.getByText('Seu certificado já foi emitido')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver certificado' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Baixar PDF' })).toHaveCount(0);
  });

  test('CERTIFIED revogado: aviso e link de detalhes, sem PDF', async ({ page }) => {
    await mockMatricula(page, 'CERTIFIED');
    await mockResult(page, resultView(APROVADO, 'CERTIFIED', { code: CODIGO, status: 'REVOKED' }));
    await page.goto('/resultado');
    await expect(page.getByRole('heading', { level: 2, name: 'Seu certificado' })).toBeVisible();
    await expect(page.getByText('Este certificado foi revogado.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver detalhes' })).toHaveAttribute('href', `/verify/${CODIGO}`);
    await expect(page.getByRole('link', { name: 'Baixar PDF' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Ver certificado' })).toHaveCount(0);
    await page.waitForTimeout(1200);
    await expectSemViolacoes(page);
  });

  test('revogado com código malformado: aviso sem link', async ({ page }) => {
    await mockMatricula(page, 'CERTIFIED');
    await mockResult(page, resultView(APROVADO, 'CERTIFIED', { code: '../x', status: 'REVOKED' }));
    await page.goto('/resultado');
    await expect(page.getByText('Este certificado foi revogado.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver detalhes' })).toHaveCount(0);
  });

  test('código malformado não vira link', async ({ page }) => {
    await mockMatricula(page, 'CERTIFIED');
    await mockResult(page, resultView(APROVADO, 'CERTIFIED', { code: '../../admin?x=1', status: 'VALID' }));
    await page.goto('/resultado');
    await expect(page.getByText('Seu certificado já foi emitido')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ver certificado' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Baixar PDF' })).toHaveCount(0);
    await expect(page.getByText('admin')).toHaveCount(0);
  });

  test('404 NO_RESULT sem matrícula: estado vazio', async ({ page }) => {
    await mockSemMatricula(page);
    await mockResult(page, 404);
    await page.goto('/resultado');
    await expect(page.getByRole('heading', { name: 'Nenhuma avaliação em andamento' })).toBeVisible();
    await expect(page.getByText('Não foi possível')).toHaveCount(0);
    await page.waitForTimeout(1200);
    await expectSemViolacoes(page);
  });

  test('IN_PROGRESS não consulta o resultado', async ({ page }) => {
    await mockMatricula(page, 'IN_PROGRESS');
    const gets = await mockResult(page, 404);
    await page.goto('/resultado');
    await expect(page.getByRole('heading', { name: 'Nenhuma avaliação em andamento' })).toBeVisible();
    expect(gets.n).toBe(0);
  });
});

test.describe('axe', () => {
  test('consentimento', async ({ page }) => {
    await mockMatricula(page, 'ASSESSING');
    await page.goto('/resultado');
    await expect(page.getByRole('button', { name: 'Ver meu resultado' })).toBeVisible();
    await page.waitForTimeout(1200);
    await expectSemViolacoes(page);
  });
  test('aprovado com liberação', async ({ page }) => {
    await mockMatricula(page, 'ASSESSING');
    await mockFinalize(page, { ...APROVADO, release: RELEASE });
    await page.goto('/resultado');
    await page.getByRole('button', { name: 'Ver meu resultado' }).click();
    await expect(page.getByText(RELEASE.code)).toBeVisible();
    await page.waitForTimeout(1200);
    await expectSemViolacoes(page);
  });
  test('reprovado', async ({ page }) => {
    await mockMatricula(page, 'ASSESSING');
    await mockFinalize(page, REPROVADO);
    await page.goto('/resultado');
    await page.getByRole('button', { name: 'Ver meu resultado' }).click();
    await expect(page.getByRole('link', { name: 'Começar de novo' })).toBeVisible();
    await page.waitForTimeout(1200);
    await expectSemViolacoes(page);
  });
});
