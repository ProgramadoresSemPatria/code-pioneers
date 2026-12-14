import { expect, test, type Page } from '@playwright/test';
import {
  bloquearYoutube,
  comSessao,
  expectSemViolacoes,
  lessonText,
  lessonVideo,
  mockLesson,
  mockOverview,
  mockTrilhas,
  playerEnviar,
  playerFrame,
  rotaAula,
  overview,
  TRILHAS,
} from './fixtures/aprendizagem';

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

  test('o diálogo informa a captura de sinais de integridade; axe sem violações', async ({ page }) => {
    await page.goto('/trilhas');
    await page.getByRole('button', { name: /Escolher/ }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Você só pode cursar uma trilha. Confirmar?');
    await expect(dialog).toContainText(
      'Durante as aulas e as avaliações, registramos sinais de integridade (colar texto, digitação muito rápida e saída da aba) para proteger o valor do certificado.',
    );
    await expect(dialog.getByRole('button', { name: /Entendi/ })).toHaveCount(0);
    await expectSemViolacoes(page);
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

test.describe('/painel', () => {
  test.beforeEach(async ({ page }) => {
    await comSessao(page);
  });

  test('abre a página inicial no painel do aluno que já tem sessão', async ({ page }) => {
    await mockOverview(page);
    await page.goto('/');
    await expect(page).toHaveURL('/painel');
    await expect(page.getByRole('heading', { level: 1, name: 'Full Stack Engineer' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Minha conta' })).toHaveAttribute('href', '/conta');
  });

  test('o Nível 1 aparece travado e suas aulas não são links', async ({ page }) => {
    await mockOverview(page);
    await page.goto('/painel');
    const modulo = page.getByRole('region', { name: /Nível 1: Interfaces/ });
    await expect(modulo).toContainText('Travado');
    await expect(page.getByRole('link', { name: /Flexbox na prática/ })).toHaveCount(0);
    await expect(modulo.getByText('Flexbox na prática')).toBeVisible();
  });

  test('aulas do módulo liberado são links para /aulas/<id>', async ({ page }) => {
    await mockOverview(page);
    await page.goto('/painel');
    await expect(page.getByRole('link', { name: /HTML semântico/ })).toHaveAttribute('href', '/aulas/l2');
    await expect(page.getByRole('link', { name: /Como a web funciona/ })).toHaveAttribute('href', '/aulas/l1');
  });

  test('mostra o progresso e o nível da checagem', async ({ page }) => {
    await mockOverview(page);
    await page.goto('/painel');
    await expect(page.getByText('1 de 6 aulas concluídas')).toBeVisible();
    const barra = page.getByRole('progressbar');
    await expect(barra).toHaveAttribute('aria-valuenow', '1');
    await expect(barra).toHaveAttribute('aria-valuemax', '6');
    await expect(page.getByText('Nível 4')).toBeVisible();
    await expect(page.getByRole('region', { name: 'Fundamentos' })).toContainText('1 de 3 concluídas');
  });

  test('rótulos da checagem: PENDING "Em avaliação", FAILED_AI "Avaliação pendente"', async ({ page }) => {
    const base = overview();
    await mockOverview(page, {
      ...base,
      modules: base.modules.map((m) =>
        m.id !== 'm1'
          ? m
          : {
              ...m,
              lessons: m.lessons.map((l) =>
                l.id === 'l2'
                  ? { ...l, comprehension: { status: 'PENDING' as const, aiLevel: null, aiFeedback: null } }
                  : l.id === 'l3'
                    ? { ...l, comprehension: { status: 'FAILED_AI' as const, aiLevel: null, aiFeedback: null } }
                    : l,
              ),
            },
      ),
    });
    await page.goto('/painel');
    await expect(page.getByRole('link', { name: /HTML semântico/ })).toContainText('Em avaliação');
    await expect(page.getByRole('link', { name: /CSS essencial/ })).toContainText('Avaliação pendente');
  });

  test('Iniciar prova fica desabilitado sem canStartExam', async ({ page }) => {
    await mockOverview(page, overview({ canStartExam: false }));
    await page.goto('/painel');
    const botao = page.getByRole('button', { name: 'Iniciar prova' });
    await expect(botao).toBeDisabled();
    await expect(botao).toHaveAccessibleDescription('Conclua todas as aulas para liberar a prova.');
  });

  test('Iniciar prova vira link com canStartExam', async ({ page }) => {
    await mockOverview(page, overview({ nivel1Unlocked: true, canStartExam: true }));
    await page.goto('/painel');
    await expect(page.getByRole('link', { name: 'Iniciar prova' })).toHaveAttribute('href', '/avaliacao/prova');
  });

  test('sem matrícula convida a escolher uma trilha', async ({ page }) => {
    await mockOverview(page, { ...overview(), enrollment: null, modules: [] });
    await page.goto('/painel');
    await expect(page.getByText('Você ainda não escolheu uma trilha')).toBeVisible();
    await expect(page.getByRole('link', { name: /Escolher uma trilha/ })).toHaveAttribute('href', '/trilhas');
  });

  test('401 leva ao login', async ({ page }) => {
    await page.route('**/api/enrollments/me', (route) =>
      route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED', message: 'x' } } }),
    );
    await page.goto('/painel');
    await expect(page).toHaveURL(/\/login\?next=%2Fpainel/);
  });

  test('axe sem violações', async ({ page }) => {
    await mockOverview(page);
    await page.goto('/painel');
    await expect(page.getByText('1 de 6 aulas concluídas')).toBeVisible();
    await expect(page.getByRole('link', { name: /HTML semântico/ })).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    await expectSemViolacoes(page);
  });
});

test.describe('/aulas', () => {
  test.beforeEach(async ({ page }) => {
    await comSessao(page);
    await bloquearYoutube(page);
  });

  test('a logo volta ao painel com a sessão e o progresso atualizado', async ({ page }) => {
    const dashboard = overview();
    const reading = dashboard.modules.find((module) => module.id === 'm1')!.lessons[1]!;
    await mockOverview(page, dashboard);
    await mockLesson(page, lessonText({ id: reading.id, title: reading.title }));
    await page.route('**/api/lessons/l2/progress', (route) => {
      reading.completed = true;
      return route.fulfill({ json: { completed: true } });
    });

    await page.goto('/painel');
    const nextLesson = page.getByRole('region', { name: 'Próxima aula' });
    await expect(nextLesson).toContainText('HTML semântico');
    await nextLesson.getByRole('link', { name: 'Continuar trilha' }).click();
    await expect(page).toHaveURL('/aulas/l2');
    await page.getByRole('button', { name: 'Marcar como lida' }).click();
    await expect(page.getByRole('heading', { name: 'Explique com suas palavras' })).toBeVisible();

    const brand = page.getByRole('link', { name: 'Code Pioneers', exact: true });
    await expect(brand).toHaveAttribute('href', '/painel');
    await brand.click();
    await expect(page).toHaveURL('/painel');
    await expect(page.getByText('2 de 6 aulas concluídas')).toBeVisible();
    await expect(nextLesson).toContainText('CSS essencial');
    await expect(nextLesson.getByRole('link', { name: 'Continuar trilha' })).toHaveAttribute('href', '/aulas/l3');
  });

  test('aula TEXT mostra título, markdown e Marcar como lida; clicar revela a explicação', async ({ page }) => {
    await mockLesson(page, lessonText());
    let corpo: unknown;
    await page.route('**/api/lessons/l1/progress', (route) => {
      corpo = route.request().postDataJSON();
      return route.fulfill({ status: 200, json: { completed: true } });
    });
    await page.goto('/aulas/l1');
    await expect(page.getByRole('heading', { level: 1, name: 'Como a web funciona' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Cliente e servidor' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Explique com suas palavras' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Marcar como lida' }).click();
    await expect(page.getByRole('heading', { name: 'Explique com suas palavras' })).toBeVisible();
    expect(corpo).toEqual({ completed: true });
  });

  test('[FR 1] duplo clique em Marcar como lida envia 1 POST', async ({ page }) => {
    await mockLesson(page, lessonText());
    let posts = 0;
    await page.route('**/api/lessons/l1/progress', async (route) => {
      posts += 1;
      await new Promise((r) => setTimeout(r, 300));
      await route.fulfill({ status: 200, json: { completed: true } });
    });
    await page.goto('/aulas/l1');
    await page.getByRole('button', { name: 'Marcar como lida' }).dblclick();
    await expect(page.getByRole('heading', { name: 'Explique com suas palavras' })).toBeVisible();
    expect(posts).toBe(1);
  });

  test('markdown não executa script nem gera href javascript:', async ({ page }) => {
    await mockLesson(
      page,
      lessonText({
        markdown: '## Seguro\n\n<script>window.__xss = 1</script>\n\n[clique](javascript:alert(1))\n\n[site](https://exemplo.com)',
      }),
    );
    await page.goto('/aulas/l1');
    await expect(page.getByRole('heading', { name: 'Seguro' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
    await expect(page.locator('main script')).toHaveCount(0);
    await expect(page.locator('main a[href^="javascript:" i]')).toHaveCount(0);
    const externo = page.getByRole('link', { name: 'site' });
    await expect(externo).toHaveAttribute('target', '_blank');
    await expect(externo).toHaveAttribute('rel', 'noopener noreferrer');
  });

  test('aula VIDEO mostra o iframe do youtube-nocookie com o título da aula', async ({ page }) => {
    await mockLesson(page, lessonVideo());
    await page.goto('/aulas/l2');
    const frame = page.locator('iframe');
    await expect(frame).toHaveAttribute('title', 'HTML semântico');
    await expect(frame).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
    await expect(page.getByText('Assistido: 0:00 de 10:00')).toBeVisible();
    await expect(page.getByText('Assista a pelo menos 80% para continuar.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Marcar como lida' })).toHaveCount(0);
  });

  test('VIDEO sem id válido mostra Vídeo indisponível e nenhum iframe', async ({ page }) => {
    await mockLesson(page, lessonVideo({ contentUrl: 'https://exemplo.com/video' }));
    await page.goto('/aulas/l2');
    await expect(page.getByText('Vídeo indisponível.')).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);
  });

  test('aula já concluída abre direto com o campo de explicação', async ({ page }) => {
    await mockLesson(page, lessonText({ progress: { watchedSeconds: 0, completed: true } }));
    await page.goto('/aulas/l1');
    await expect(page.getByRole('heading', { name: 'Explique com suas palavras' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Marcar como lida' })).toHaveCount(0);
  });

  test('403 MODULE_LOCKED mostra aviso e link para o painel', async ({ page }) => {
    await page.route(rotaAula('l9'), (route) =>
      route.fulfill({ status: 403, json: { error: { code: 'MODULE_LOCKED', message: 'x' } } }),
    );
    await page.goto('/aulas/l9');
    await expect(page.getByText('Este módulo ainda está travado.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Voltar ao painel' })).toHaveAttribute('href', '/painel');
  });

  test('404 mostra Aula não encontrada', async ({ page }) => {
    await page.route(rotaAula('l9'), (route) =>
      route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } }),
    );
    await page.goto('/aulas/l9');
    await expect(page.getByText('Aula não encontrada.')).toBeVisible();
  });

  test('lessonId é codificado nas rotas da API', async ({ page }) => {
    const urls: string[] = [];
    await page.route('**/api/lessons/**', (route) => {
      urls.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: 'x' } } });
    });
    await page.goto('/aulas/a%2F..%2Fb');
    await expect(page.getByText('Aula não encontrada.')).toBeVisible();
    expect(urls).toEqual(['/api/lessons/a%2F..%2Fb']);
  });

  test('401 leva ao login', async ({ page }) => {
    await page.route(rotaAula('l1'), (route) =>
      route.fulfill({ status: 401, json: { error: { code: 'UNAUTHENTICATED', message: 'x' } } }),
    );
    await page.goto('/aulas/l1');
    await expect(page).toHaveURL(/\/login\?next=%2Faulas%2Fl1/);
  });

  for (const [nome, lesson, id] of [
    ['TEXT', lessonText(), 'l1'],
    ['VIDEO', lessonVideo(), 'l2'],
  ] as const) {
    test(`axe sem violações (${nome})`, async ({ page }) => {
      await mockLesson(page, lesson);
      await page.goto(`/aulas/${id}`);
      await expect(page.getByRole('heading', { level: 1, name: lesson.title })).toBeVisible();
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
      await expectSemViolacoes(page);
    });
  }

  test.describe('vídeo de apoio em aula TEXT', () => {
    const apoio = () =>
      lessonText({
        video: {
          youtubeId: 'dQw4w9WgXcQ',
          title: 'Como a web funciona na prática',
          channel: 'Canal Exemplo',
          durationSec: 600,
          guide:
            '## Sobre o vídeo\n\nMostra o ciclo de requisição.\n\n## Relação com a aula\n\nReforça cliente e servidor.\n\n## Pontos de atenção\n\nO texto da aula é a fonte principal.\n',
        },
      });

    test('mostra iframe, aviso, crédito e link; Marcar como lida segue disponível', async ({ page }) => {
      await mockLesson(page, apoio());
      await page.goto('/aulas/l1');
      const frame = page.locator('iframe');
      await expect(frame).toHaveCount(1);
      await expect(frame).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
      await expect(frame).toHaveAttribute('title', 'Como a web funciona na prática');
      await expect(page.getByText('Vídeo de apoio (opcional). O texto da aula traz todo o conteúdo.')).toBeVisible();
      await expect(page.getByText('Vídeo: Como a web funciona na prática, do canal Canal Exemplo.')).toBeVisible();
      const link = page.getByRole('link', { name: 'Assistir no YouTube' });
      await expect(link).toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
      await expect(link).toHaveAttribute('target', '_blank');
      await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(page.getByRole('button', { name: 'Marcar como lida' })).toBeVisible();
      await expect(page.getByText('Assista a pelo menos 80% para continuar.')).toHaveCount(0);
    });

    test('Guia do vídeo abre por teclado e mostra o conteúdo', async ({ page }) => {
      await mockLesson(page, apoio());
      await page.goto('/aulas/l1');
      await expect(page.getByRole('heading', { name: 'Sobre o vídeo' })).toBeHidden();
      await page.getByText('Guia do vídeo', { exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'Sobre o vídeo' })).toBeVisible();
    });

    test('sem vídeo, nenhum iframe', async ({ page }) => {
      await mockLesson(page, lessonText({ video: null }));
      await page.goto('/aulas/l1');
      await expect(page.getByRole('heading', { level: 1, name: 'Como a web funciona' })).toBeVisible();
      await expect(page.locator('iframe')).toHaveCount(0);
    });

    test('a página pede a aula com ?include=video', async ({ page }) => {
      await mockLesson(page, apoio());
      const req = page.waitForRequest((r) => new URL(r.url()).pathname === '/api/lessons/l1');
      await page.goto('/aulas/l1');
      expect(new URL((await req).url()).searchParams.get('include')).toBe('video');
    });

    test('API antiga (resposta sem a chave video): aula carrega sem iframe e com Marcar como lida', async ({ page }) => {
      const antiga = lessonText();
      delete antiga.video;
      await mockLesson(page, antiga);
      await page.goto('/aulas/l1');
      await expect(page.getByRole('heading', { level: 1, name: 'Como a web funciona' })).toBeVisible();
      await expect(page.locator('iframe')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Marcar como lida' })).toBeVisible();
    });

    test('iframe do vídeo de apoio mede no mínimo 200×200 e sem rolagem horizontal', async ({ page }) => {
      await mockLesson(page, apoio());
      await page.goto('/aulas/l1');
      const box = await page.locator('iframe').boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(200);
      expect(box!.height).toBeGreaterThanOrEqual(200);
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(w).toBeLessThanOrEqual(page.viewportSize()!.width);
    });

    test('axe sem violações com o guia aberto e sem rolagem horizontal', async ({ page }) => {
      await mockLesson(page, apoio());
      await page.goto('/aulas/l1');
      await page.getByText('Guia do vídeo', { exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Pontos de atenção' })).toBeVisible();
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
      await expectSemViolacoes(page);
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(w).toBeLessThanOrEqual(page.viewportSize()!.width);
    });
  });

  test.describe('progresso do vídeo', () => {
    test('iframe da aula VIDEO mede no mínimo 200×200 e sem rolagem horizontal', async ({ page }) => {
      await mockLesson(page, lessonVideo());
      await page.goto('/aulas/l2');
      const box = await page.locator('iframe').boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(200);
      expect(box!.height).toBeGreaterThanOrEqual(200);
      const w = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(w).toBeLessThanOrEqual(page.viewportSize()!.width);
    });

    async function abrir(page: import('@playwright/test').Page, resposta: { completed: boolean } = { completed: false }) {
      await page.clock.install();
      await mockLesson(page, lessonVideo());
      await mockOverview(page);
      const corpos: unknown[] = [];
      await page.route('**/api/lessons/l2/progress', (route) => {
        corpos.push(route.request().postDataJSON());
        return route.fulfill({ status: 200, json: resposta });
      });
      await page.goto('/aulas/l2');
      await expect(page.locator('iframe')).toBeVisible();
      await expect.poll(() => page.frames().some((f) => f.url().startsWith('https://www.youtube-nocookie.com/'))).toBe(true);
      return corpos;
    }

    test('envia { watchedSeconds } a cada 15 s só quando mudou e atualiza o texto', async ({ page }) => {
      const corpos = await abrir(page);
      await playerEnviar(page, [10, 11, 12]);
      await expect(page.getByText('Assistido: 0:02 de 10:00')).toBeVisible();
      await page.clock.runFor(15_000);
      await expect.poll(() => corpos.length).toBe(1);
      await page.clock.runFor(15_000); // nada mudou: não envia
      await playerEnviar(page, [13]);
      await expect(page.getByText('Assistido: 0:03 de 10:00')).toBeVisible();
      await page.clock.runFor(15_000);
      await expect.poll(() => corpos.length).toBe(2);
      expect(corpos).toEqual([{ watchedSeconds: 2 }, { watchedSeconds: 3 }]);
    });

    test('ignora mensagens que não vêm do iframe', async ({ page }) => {
      await abrir(page);
      await page.evaluate(() => {
        for (const t of [10, 11, 12]) {
          window.postMessage(JSON.stringify({ event: 'infoDelivery', info: { currentTime: t, playerState: 1 } }), '*');
        }
      });
      await playerEnviar(page, [20, 21]);
      await expect(page.getByText('Assistido: 0:01 de 10:00')).toBeVisible();
    });

    test('completed: true na resposta revela Explique com suas palavras', async ({ page }) => {
      await abrir(page, { completed: true });
      await expect(page.getByRole('heading', { name: 'Explique com suas palavras' })).toHaveCount(0);
      await playerEnviar(page, [10, 11, 12]);
      await expect(page.getByText('Assistido: 0:02 de 10:00')).toBeVisible();
      await page.clock.runFor(15_000);
      await expect(page.getByRole('heading', { name: 'Explique com suas palavras' })).toBeVisible();
    });

    test('ao sair da aula envia o progresso pendente (keepalive)', async ({ page }) => {
      const corpos = await abrir(page);
      await playerEnviar(page, [10, 11, 12]);
      await expect(page.getByText('Assistido: 0:02 de 10:00')).toBeVisible();
      await page.getByRole('link', { name: 'Painel', exact: true }).click();
      await expect(page).toHaveURL('/painel');
      await expect.poll(() => corpos).toEqual([{ watchedSeconds: 2 }]);
    });

    test('completed na resposta do keepalive (visibilitychange) libera a checagem', async ({ page }) => {
      await abrir(page, { completed: true });
      await playerEnviar(page, [10, 11, 12]);
      await expect(page.getByText('Assistido: 0:02 de 10:00')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Explique com suas palavras' })).toHaveCount(0);
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect(page.getByRole('heading', { name: 'Explique com suas palavras' })).toBeVisible();
    });

    test('pagehide e visibilitychange (hidden) salvam sem esperar os 15 s, sem duplicar', async ({ page }) => {
      const corpos = await abrir(page);
      await playerEnviar(page, [10, 11, 12]);
      await expect(page.getByText('Assistido: 0:02 de 10:00')).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await expect.poll(() => corpos).toEqual([{ watchedSeconds: 2 }]);
      await playerEnviar(page, [13]);
      await expect(page.getByText('Assistido: 0:03 de 10:00')).toBeVisible();
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await expect.poll(() => corpos).toEqual([{ watchedSeconds: 2 }, { watchedSeconds: 3 }]);
    });

    test('o progresso do vídeo usa o id da aula codificado', async ({ page }) => {
      await page.clock.install();
      await bloquearYoutube(page);
      await page.route(rotaAula('v1'), (route) =>
        route.fulfill({ status: 200, json: lessonVideo({ id: 'x/y' }) }),
      );
      const caminhos: string[] = [];
      await page.route('**/api/lessons/**/progress', (route) => {
        caminhos.push(new URL(route.request().url()).pathname);
        return route.fulfill({ status: 200, json: { completed: false } });
      });
      await page.goto('/aulas/v1');
      await expect.poll(() => page.frames().some((f) => f.url().startsWith('https://www.youtube-nocookie.com/'))).toBe(true);
      await playerEnviar(page, [10, 11, 12]);
      await expect(page.getByText('Assistido: 0:02 de 10:00')).toBeVisible();
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      await expect.poll(() => caminhos).toEqual(['/api/lessons/x%2Fy/progress']);
    });

    test('reenvia listening (id e channel widget) até o player responder', async ({ page }) => {
      await abrir(page);
      const recebidas = () => playerFrame(page).evaluate(() => (window as unknown as { __got: string[] }).__got);
      await page.clock.runFor(750);
      const antes = await recebidas();
      expect(antes.length).toBeGreaterThanOrEqual(3);
      for (const m of antes) expect(JSON.parse(m)).toEqual({ event: 'listening', id: 1, channel: 'widget' });
      await playerEnviar(page, [1]);
      await expect(page.getByText('Assistido: 0:00 de 10:00')).toBeVisible();
      const n = (await recebidas()).length;
      await page.clock.runFor(2_000);
      expect((await recebidas()).length).toBe(n);
    });
  });
});

test.describe('checagem de entendimento', () => {
  const TEXTO = 'O navegador envia uma requisição HTTP e o servidor devolve a resposta.';
  const concluida = () => lessonText({ progress: { watchedSeconds: 0, completed: true } });

  test.beforeEach(async ({ page }) => {
    await comSessao(page);
  });

  /** GET /api/comprehension/:id responde, em ordem, os `respostas`; a última se repete. */
  async function mockCheck(page: Page, id: string, respostas: object[]) {
    let n = 0;
    await page.route(`**/api/comprehension/${id}`, (route) => {
      const json = respostas[Math.min(n, respostas.length - 1)];
      n += 1;
      return route.fulfill({ status: 200, json });
    });
    return () => n;
  }

  async function mockSubmit(page: Page, checkId = 'c1') {
    const corpos: unknown[] = [];
    await page.route('**/api/lessons/l1/comprehension', (route) => {
      corpos.push(route.request().postDataJSON());
      return route.fulfill({ status: 202, json: { checkId } });
    });
    return corpos;
  }

  const DONE = { status: 'DONE' as const, aiLevel: 4, aiFeedback: 'Boa explicação, falta falar de DNS.' };
  const PENDING = { status: 'PENDING' as const, aiLevel: null, aiFeedback: null };

  test('enviar a explicação mostra "Nível 4" depois do polling', async ({ page }) => {
    await mockLesson(page, concluida());
    const corpos = await mockSubmit(page);
    await mockCheck(page, 'c1', [PENDING, DONE]);
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await page.getByRole('button', { name: 'Enviar explicação' }).click();
    const status = page.locator('[aria-live="polite"]').filter({ hasText: 'Avaliando sua explicação…' });
    await expect(status).toBeVisible();
    await expect(page.getByText('Nível 4')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Boa explicação, falta falar de DNS.')).toBeVisible();
    expect(corpos).toEqual([{ responseText: TEXTO }]);
  });

  test('FAILED_AI mostra Avaliação pendente; Tentar de novo reenvia o mesmo texto', async ({ page }) => {
    await mockLesson(page, concluida());
    const corpos = await mockSubmit(page);
    await mockCheck(page, 'c1', [{ status: 'FAILED_AI', aiLevel: null, aiFeedback: null }]);
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await page.getByRole('button', { name: 'Enviar explicação' }).click();
    await expect(page.getByText('Avaliação pendente')).toBeVisible();
    await page.getByRole('button', { name: 'Tentar de novo' }).click();
    await expect.poll(() => corpos.length).toBe(2);
    expect(corpos[1]).toEqual(corpos[0]);
    await expect(page.getByText('Avaliação pendente')).toBeVisible();
  });

  test('menos de 30 caracteres: botão desabilitado, contador visível e nenhum POST', async ({ page }) => {
    await mockLesson(page, concluida());
    const corpos = await mockSubmit(page);
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill('doze letras.');
    await expect(page.getByText('12/3000')).toBeVisible();
    const botao = page.getByRole('button', { name: 'Enviar explicação' });
    await expect(botao).toBeDisabled();
    await botao.click({ force: true });
    expect(corpos).toHaveLength(0);
  });

  test('[FR 1] duplo clique em Enviar explicação envia 1 POST', async ({ page }) => {
    await mockLesson(page, concluida());
    let posts = 0;
    await page.route('**/api/lessons/l1/comprehension', async (route) => {
      posts += 1;
      await new Promise((r) => setTimeout(r, 300));
      await route.fulfill({ status: 202, json: { checkId: 'c1' } });
    });
    await mockCheck(page, 'c1', [DONE]);
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await page.getByRole('button', { name: 'Enviar explicação' }).dblclick();
    await expect(page.getByText('Nível 4')).toBeVisible();
    expect(posts).toBe(1);
  });

  test('[FR 2] abrir com check PENDING retoma o polling sem novo POST', async ({ page }) => {
    await mockLesson(page, { ...concluida(), comprehension: { checkId: 'c9', ...PENDING } });
    const corpos = await mockSubmit(page);
    const chamadas = await mockCheck(page, 'c9', [PENDING, DONE]);
    await page.goto('/aulas/l1');
    await expect(page.getByText('Nível 4')).toBeVisible({ timeout: 10_000 });
    expect(chamadas()).toBeGreaterThanOrEqual(2);
    expect(corpos).toHaveLength(0);
  });

  test('[FR 3] estourar 90 s mostra "A avaliação está demorando." e Verificar de novo', async ({ page }) => {
    await page.clock.install();
    await mockLesson(page, { ...concluida(), comprehension: { checkId: 'c9', ...PENDING } });
    const chamadas = await mockCheck(page, 'c9', [PENDING]);
    await page.goto('/aulas/l1');
    await expect(page.getByText('Avaliando sua explicação…')).toBeVisible();
    await page.clock.runFor(91_000);
    await expect(page.getByText('A avaliação está demorando.')).toBeVisible();
    const antes = chamadas();
    await page.getByRole('button', { name: 'Verificar de novo' }).click();
    await expect.poll(() => chamadas()).toBeGreaterThan(antes);
    await expect(page.getByText('Avaliando sua explicação…')).toBeVisible();
  });

  test('colar no campo envia um evento paste (sem severity) em até 10 s', async ({ page }) => {
    await page.clock.install();
    await mockLesson(page, concluida());
    const corpos: { events?: { type: string; severity?: unknown }[] }[] = [];
    await page.route('**/api/integrity-events', (route) => {
      corpos.push(route.request().postDataJSON() as (typeof corpos)[number]);
      return route.fulfill({ status: 204 });
    });
    await page.goto('/aulas/l1');
    const campo = page.getByRole('textbox', { name: 'Explique com suas palavras' });
    await campo.focus();
    await campo.evaluate((el) => {
      const dt = new DataTransfer();
      dt.setData('text/plain', 'texto colado de fora');
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await page.clock.runFor(10_000);
    await expect.poll(() => corpos.length).toBe(1);
    const eventos = corpos.flatMap((c) => c.events ?? []);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]?.type).toBe('paste');
    expect(eventos[0]).not.toHaveProperty('severity');
  });

  test('reabrir com FAILED_AI pede para reescrever; retry usa o texto digitado', async ({ page }) => {
    await mockLesson(page, {
      ...concluida(),
      comprehension: { checkId: 'c9', status: 'FAILED_AI', aiLevel: null, aiFeedback: null },
    });
    const corpos = await mockSubmit(page, 'c10');
    await mockCheck(page, 'c10', [PENDING, DONE]);
    await page.goto('/aulas/l1');
    await expect(page.getByText('Avaliação pendente')).toBeVisible();
    await expect(page.getByText('Reescreva sua explicação para tentar de novo.')).toBeVisible();
    const retry = page.getByRole('button', { name: 'Tentar de novo' });
    await expect(retry).toBeDisabled();
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(page.getByText('Nível 4')).toBeVisible({ timeout: 10_000 });
    expect(corpos).toEqual([{ responseText: TEXTO }]);
  });

  test('sair da aula com o POST em andamento não inicia polling', async ({ page }) => {
    await page.clock.install();
    await mockLesson(page, concluida());
    await page.route('**/api/enrollments/me', (route) => route.fulfill({ status: 200, json: overview() }));
    let soltar: () => void = () => undefined;
    const liberado = new Promise<void>((r) => (soltar = r));
    await page.route('**/api/lessons/l1/comprehension', async (route) => {
      await liberado;
      await route.fulfill({ status: 202, json: { checkId: 'c1' } });
    });
    let gets = 0;
    await page.route('**/api/comprehension/*', (route) => {
      gets += 1;
      return route.fulfill({ status: 200, json: PENDING });
    });
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await page.getByRole('button', { name: 'Enviar explicação' }).click();
    await page.getByRole('link', { name: 'Painel', exact: true }).click();
    await expect(page).toHaveURL('/painel');
    const resposta = page.waitForResponse('**/api/lessons/l1/comprehension');
    soltar();
    await resposta;
    await page.clock.runFor(5_000);
    expect(gets).toBe(0);
    await expect(page).toHaveURL('/painel');
  });

  test('depois de enviar, o foco vai para a região de status', async ({ page }) => {
    await mockLesson(page, concluida());
    await mockSubmit(page);
    await mockCheck(page, 'c1', [PENDING]);
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await page.getByRole('button', { name: 'Enviar explicação' }).click();
    await expect(page.getByText('Avaliando sua explicação…')).toBeVisible();
    await expect(page.locator('#explique-status')).toBeFocused();
  });

  test('Enviar nova explicação devolve o foco ao campo', async ({ page }) => {
    await mockLesson(page, { ...concluida(), comprehension: { checkId: 'c9', ...DONE } });
    await page.goto('/aulas/l1');
    await page.getByRole('button', { name: 'Enviar nova explicação' }).click();
    await expect(page.getByRole('textbox', { name: 'Explique com suas palavras' })).toBeFocused();
  });

  test.describe('integridade: saída da aba', () => {
    type Evt = { type: string; payload?: { durationMs?: number } };
    async function abrir(page: Page) {
      await page.clock.install();
      await mockLesson(page, concluida());
      const eventos: Evt[] = [];
      await page.route('**/api/integrity-events', (route) => {
        eventos.push(...((route.request().postDataJSON() as { events?: Evt[] }).events ?? []));
        return route.fulfill({ status: 204 });
      });
      await page.goto('/aulas/l1');
      await expect(page.getByRole('textbox', { name: 'Explique com suas palavras' })).toBeVisible();
      return eventos;
    }
    const visibilidade = (page: Page, v: 'hidden' | 'visible') =>
      page.evaluate((estado) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => estado });
        document.dispatchEvent(new Event('visibilitychange'));
      }, v);

    test('hidden, 12 s e visible geram um tab_blur de ~12000 ms no flush de 10 s', async ({ page }) => {
      const eventos = await abrir(page);
      await visibilidade(page, 'hidden');
      await page.clock.runFor(12_000);
      await visibilidade(page, 'visible');
      await page.clock.runFor(10_000);
      await expect.poll(() => eventos.filter((e) => e.type === 'tab_blur').length).toBe(1);
      const ms = eventos.find((e) => e.type === 'tab_blur')?.payload?.durationMs ?? 0;
      expect(ms).toBeGreaterThanOrEqual(11_900);
      expect(ms).toBeLessThanOrEqual(12_100);
    });

    test('hidden seguido de pagehide (sair da página) não gera tab_blur', async ({ page }) => {
      const eventos = await abrir(page);
      await visibilidade(page, 'hidden');
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      // sentinela: um paste depois do pagehide prova que o lote seguinte foi enviado
      await page.getByRole('textbox', { name: 'Explique com suas palavras' }).evaluate((el) => {
        const dt = new DataTransfer();
        dt.setData('text/plain', 'x');
        el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      });
      await visibilidade(page, 'visible');
      await page.clock.runFor(10_000);
      await expect.poll(() => eventos.some((e) => e.type === 'paste')).toBe(true);
      expect(eventos.filter((e) => e.type === 'tab_blur')).toHaveLength(0);
    });
  });

  const PENDENTE_MSG = 'Sua explicação anterior ainda está sendo avaliada.';

  /** 409 CHECK_PENDING no POST; o GET da aula passa a trazer o checkId do check em andamento. */
  async function mock409(page: Page, aula: object) {
    await bloquearYoutube(page);
    let posts = 0;
    await page.route('**/api/lessons/l1/comprehension', (route) => {
      posts += 1;
      return route.fulfill({
        status: 409,
        json: { error: { code: 'CHECK_PENDING', message: PENDENTE_MSG } },
      });
    });
    // 1ª leitura: aula sem check (abre com o campo livre); depois do 409, já com o check em andamento.
    let gets = 0;
    await page.route(rotaAula('l1'), (route) => {
      gets += 1;
      return route.fulfill({ status: 200, json: gets === 1 ? { ...aula, comprehension: null } : aula });
    });
    return { posts: () => posts, gets: () => gets };
  }

  test('409 CHECK_PENDING avisa, busca o checkId na aula e retoma o polling até o resultado', async ({ page }) => {
    const aula = concluida();
    await mock409(page, { ...aula, comprehension: { checkId: 'c7', ...PENDING } });
    await mockCheck(page, 'c7', [PENDING, DONE]);
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await page.getByRole('button', { name: 'Enviar explicação' }).click();
    await expect(page.getByText('Avaliando sua explicação…')).toBeVisible();
    await expect(page.getByText('Nível 4')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Não foi possível enviar. Tente de novo.')).toHaveCount(0);
  });

  test('409 CHECK_PENDING mostra o aviso (não o erro genérico) enquanto avalia; axe sem violações', async ({ page }) => {
    await mock409(page, { ...concluida(), comprehension: { checkId: 'c7', ...PENDING } });
    await mockCheck(page, 'c7', [PENDING]);
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await page.getByRole('button', { name: 'Enviar explicação' }).click();
    await expect(page.getByText(PENDENTE_MSG)).toBeVisible();
    await expect(page.getByText('Avaliando sua explicação…')).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    await expectSemViolacoes(page);
  });

  test('409 CHECK_PENDING sem checkId na aula cai na mensagem genérica e volta a idle', async ({ page }) => {
    await mock409(page, concluida());
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await page.getByRole('button', { name: 'Enviar explicação' }).click();
    await expect(page.getByText('Não foi possível enviar. Tente de novo.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar explicação' })).toBeEnabled();
  });

  test('429 mostra "Muitos envios seguidos" e volta a idle; axe sem violações', async ({ page }) => {
    await mockLesson(page, concluida());
    await page.route('**/api/lessons/l1/comprehension', (route) =>
      route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED', message: 'Too Many Requests' } } }),
    );
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await page.getByRole('button', { name: 'Enviar explicação' }).click();
    await expect(page.getByText('Muitos envios seguidos. Aguarde um minuto e tente de novo.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enviar explicação' })).toBeEnabled();
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    await expectSemViolacoes(page);
  });

  test('429 DAILY_LIMIT mostra mensagem própria do limite diário; axe sem violações', async ({ page }) => {
    await mockLesson(page, concluida());
    await page.route('**/api/lessons/l1/comprehension', (route) =>
      route.fulfill({
        status: 429,
        json: { error: { code: 'DAILY_LIMIT', message: 'Você atingiu o limite diário.' } },
      }),
    );
    await page.goto('/aulas/l1');
    await page.getByRole('textbox', { name: 'Explique com suas palavras' }).fill(TEXTO);
    await page.getByRole('button', { name: 'Enviar explicação' }).click();
    await expect(
      page.getByText('Você chegou ao limite de explicações de hoje. Tente de novo amanhã.'),
    ).toBeVisible();
    await expect(page.getByText('Aguarde um minuto')).toHaveCount(0);
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    await expectSemViolacoes(page);
  });

  test('aviso de captura associado ao campo por aria-describedby; axe sem violações', async ({ page }) => {
    await mockLesson(page, concluida());
    await page.goto('/aulas/l1');
    const campo = page.getByRole('textbox', { name: 'Explique com suas palavras' });
    const aviso =
      'Para proteger o seu certificado, registramos quando você cola texto, digita muito rápido ou sai da aba. Desses sinais guardamos só números (tamanho e tempo), nunca o conteúdo. Sua resposta é salva para a correção.';
    await expect(page.getByText(aviso)).toBeVisible();
    await expect(campo).toHaveAccessibleDescription(new RegExp(aviso.slice(0, 40)));
    await expect(campo).toHaveAttribute('aria-describedby', /explique-dica.*explique-captura.*explique-contador/);
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    await expectSemViolacoes(page);
  });

  test('axe sem violações com o resultado na tela', async ({ page }) => {
    await mockLesson(page, { ...concluida(), comprehension: { checkId: 'c9', ...DONE } });
    await page.goto('/aulas/l1');
    await expect(page.getByText('Nível 4')).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    await expectSemViolacoes(page);
  });
});
