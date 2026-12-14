import { expect, test, type Page } from '@playwright/test';
import {
  comSessao,
  lessonText,
  lessonVideo,
  mockLesson,
  mockOverview,
  mockTrilhas,
} from './fixtures/aprendizagem';

const SANDBOX =
  'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox';

/** Registra violações de CSP (evento e mensagem de console). */
async function vigiarCsp(page: Page): Promise<string[]> {
  const violacoes: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violacoes.push(`console: ${m.text()}`);
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      console.log(`SPV ${e.violatedDirective} ${e.blockedURI}`);
      (window as unknown as { __spv: string[] }).__spv ??= [];
      (window as unknown as { __spv: string[] }).__spv.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on('console', (m) => {
    if (m.text().startsWith('SPV ')) violacoes.push(m.text());
  });
  return violacoes;
}

test.describe('CSP com nonce', () => {
  test('o documento traz CSP com nonce e frame-src do YouTube', async ({ page }) => {
    const res = await page.goto('/login');
    const csp = res!.headers()['content-security-policy'];
    expect(csp).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
    expect(csp).toContain('frame-src https://www.youtube-nocookie.com');
    expect(csp).not.toContain('unsafe-eval');
  });

  test('cada request recebe um nonce diferente', async ({ page }) => {
    const a = (await page.goto('/login'))!.headers()['content-security-policy'];
    const b = (await page.goto('/login'))!.headers()['content-security-policy'];
    expect(a).not.toBe(b);
  });

  test('caminhos com ponto ou parecidos com api/_next também levam CSP', async ({ request }) => {
    for (const path of ['/aulas/x.y', '/nao-existe.php', '/apiqualquer', '/verify/ABC.DEF']) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.headers()['content-security-policy'], path).toMatch(/'nonce-[^']+'/);
    }
  });

  test('o HTML não é cacheável por intermediários (Cache-Control)', async ({ request }) => {
    const res = await request.get('/login');
    expect(res.headers()['cache-control']).toMatch(/no-store|private/);
  });

  test('redirect de rota privada também leva a CSP', async ({ request }) => {
    const res = await request.get('/painel', { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
  });

  test('sem violações em /trilhas e /painel', async ({ page }) => {
    const v = await vigiarCsp(page);
    await comSessao(page);
    await mockTrilhas(page);
    await mockOverview(page);
    await page.goto('/trilhas');
    await expect(page.getByRole('article')).toHaveCount(3);
    await page.goto('/painel');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(v).toEqual([]);
  });

  test('sem violações na aula de texto', async ({ page }) => {
    const v = await vigiarCsp(page);
    await comSessao(page);
    await mockOverview(page);
    await mockLesson(page, lessonText());
    await page.goto('/aulas/l1');
    await expect(page.getByRole('heading', { name: 'Cliente e servidor' })).toBeVisible();
    expect(v).toEqual([]);
  });

  test('aula em vídeo: iframe com sandbox, sem violações', async ({ page }) => {
    const v = await vigiarCsp(page);
    await comSessao(page);
    await mockOverview(page);
    await mockLesson(page, lessonVideo());
    await page.goto('/aulas/l2');
    const frame = page.locator('iframe');
    await expect(frame).toHaveAttribute('sandbox', SANDBOX);
    await expect(frame).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\//);
    await expect.poll(() => page.frames().some((f) => f.url().startsWith('https://www.youtube-nocookie.com/'))).toBe(true);
    expect(v).toEqual([]);
  });

  test('sem violações numa tela de auth', async ({ page }) => {
    const v = await vigiarCsp(page);
    await page.goto('/cadastro');
    await expect(page.getByLabel('Nome')).toBeVisible();
    expect(v).toEqual([]);
  });
});

test.describe('Cabeçalhos de segurança estáticos', () => {
  const esperados = {
    'strict-transport-security': 'max-age=63072000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy':
      'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  };

  test('o documento HTML traz os 4 cabeçalhos (e a CSP continua uma só)', async ({ request }) => {
    const res = await request.get('/login');
    const h = res.headers();
    for (const [k, v] of Object.entries(esperados)) expect(h[k], k).toBe(v);
    expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(h['permissions-policy']).not.toMatch(/fullscreen|encrypted-media|picture-in-picture/);
  });

  test('um asset de /_next/static também traz os cabeçalhos', async ({ request }) => {
    const html = await (await request.get('/login')).text();
    const src = /src="(\/_next\/static\/[^"]+\.js[^"]*)"/.exec(html)?.[1];
    expect(src).toBeTruthy();
    const res = await request.get(src!);
    expect(res.status()).toBe(200);
    for (const [k, v] of Object.entries(esperados)) expect(res.headers()[k], k).toBe(v);
  });
});
