import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E_PROXY_SECRET } from './proxy-secret.mjs';
import { CODES, KEY_ID, PUBLIC_KEY } from './verify-fixtures.mjs';
import { ORIGEM } from './fixtures/resultado';

// 32 bytes em base64url (43 caracteres): formato do token de liberação.
const TOKEN = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ';
const BASE = '/certificado/liberar';
const LIBERAR = `${BASE}#${TOKEN}`; // o token vai no fragmento (ADR 0027)
const user = { id: 'u1', name: 'Ada Lovelace', email: 'ada@exemplo.com', role: 'STUDENT' };

async function comSessao(page: Page) {
  await page.context().addCookies([{ name: 'cp_session', value: 'teste', url: ORIGEM }]);
}

// A página /verify busca no servidor (fake-api.mjs); o navegador busca a chave pública aqui.
async function mockChaves(page: Page, opts: { active?: boolean; retiredAt?: string | null; fail?: boolean } = {}) {
  await page.route('**/.well-known/cert-keys.json', (route) =>
    opts.fail
      ? route.fulfill({ status: 500, body: 'erro' })
      : route.fulfill({
          status: 200,
          json: {
            keys: [{ keyId: KEY_ID, alg: 'Ed25519', publicKey: PUBLIC_KEY, active: opts.active ?? true, retiredAt: opts.retiredAt ?? null }],
          },
        }),
  );
}

async function axeGraves(page: Page) {
  await page.waitForTimeout(1200); // entrada escalonada termina antes de medir as cores
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  return violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

const erroRelease = (status: number, code: string, details?: Record<string, number>) => ({
  status,
  json: { error: { code, message: 'x', ...(details ? { details } : {}) } },
});

test.describe('liberação do certificado', () => {
  test('sem sessão: guarda o token, vai para /login?next=/certificado/liberar, volta e libera; storage limpo', async ({ page }) => {
    let logado = false;
    const pedidos: { url: string; referer?: string }[] = [];
    page.on('request', (r) => pedidos.push({ url: r.url(), referer: r.headers()['referer'] }));
    await page.route('**/api/auth/me', (route) =>
      logado
        ? route.fulfill({ status: 200, json: user })
        : route.fulfill(erroRelease(401, 'UNAUTHORIZED')),
    );
    await page.route('**/api/auth/login', (route) => {
      logado = true;
      return route.fulfill({
        status: 200,
        json: user,
        headers: { 'set-cookie': 'cp_session=teste; Path=/; SameSite=Lax' },
      });
    });
    let corpo: unknown;
    await page.route('**/api/certificates/release', (route) => {
      corpo = route.request().postDataJSON();
      return route.fulfill({ status: 200, json: { code: CODES.valid } });
    });
    await mockChaves(page);

    await page.goto(LIBERAR);
    await expect(page).toHaveURL(`/login?next=${encodeURIComponent(BASE)}`);
    expect(await page.evaluate(() => sessionStorage.length)).toBe(1);

    await page.getByLabel('E-mail').fill('ada@exemplo.com');
    await page.getByLabel('Senha').fill('senha-forte-1');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page).toHaveURL(BASE);
    await expect(page.getByLabel('Código de liberação')).toBeVisible();
    expect(await page.evaluate(() => sessionStorage.length)).toBe(0); // consumido e apagado

    await page.getByLabel('Código de liberação').fill('ABCD-EFGH-JKMN');
    await page.getByRole('button', { name: 'Liberar certificado' }).click();
    await expect(page).toHaveURL(`/verify/${CODES.valid}`);
    expect(corpo).toEqual({ token: TOKEN, code: 'ABCD-EFGH-JKMN' });
    expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
    // O token nunca foi para o servidor: nem na URL de request nenhuma, nem no Referer.
    for (const p of pedidos) {
      expect(p.url).not.toContain(TOKEN);
      expect(p.referer ?? '').not.toContain(TOKEN);
    }
  });

  test('o token nunca aparece em requests ao servidor (path, query, Referer) e o hash sai da barra', async ({ page }) => {
    await comSessao(page);
    const pedidos: { url: string; referer?: string }[] = [];
    page.on('request', (r) => pedidos.push({ url: r.url(), referer: r.headers()['referer'] }));
    await page.goto(LIBERAR);
    await expect(page.getByLabel('Código de liberação')).toBeVisible();
    await expect.poll(() => new URL(page.url()).hash).toBe('');
    expect(page.url()).toBe(`${ORIGEM}${BASE}`);
    expect(pedidos.length).toBeGreaterThan(0);
    for (const p of pedidos) {
      expect(p.url).not.toContain(TOKEN);
      expect(p.referer ?? '').not.toContain(TOKEN);
    }
  });

  test('hashchange: colar o link estando já em /certificado/liberar lê o token e limpa a barra', async ({ page }) => {
    await comSessao(page);
    let corpo: unknown;
    await page.route('**/api/certificates/release', (route) => {
      corpo = route.request().postDataJSON();
      return route.fulfill(erroRelease(422, 'INVALID_RELEASE_CODE', { remainingAttempts: 3 }));
    });
    await page.goto(BASE);
    await expect(page.getByText('Abra o link que você recebeu')).toBeVisible();
    await page.evaluate((t) => {
      location.hash = t;
    }, TOKEN);
    await expect(page.getByLabel('Código de liberação')).toBeVisible();
    await expect.poll(() => new URL(page.url()).hash).toBe('');
    await page.getByLabel('Código de liberação').fill('ABCD-EFGH-JKMN');
    await page.getByRole('button', { name: 'Liberar certificado' }).click();
    await expect(page.getByText('Código incorreto. Restam 3 tentativas.')).toBeVisible();
    expect(corpo).toEqual({ token: TOKEN, code: 'ABCD-EFGH-JKMN' });
  });

  test('a rota antiga com o token no path dá 404', async ({ page }) => {
    await comSessao(page);
    const res = await page.goto(`${BASE}/${TOKEN}`);
    expect(res?.status()).toBe(404);
  });

  test('a resposta tem Referrer-Policy no-referrer e X-Robots-Tag, um valor só', async ({ page }) => {
    await comSessao(page);
    const res = await page.goto(LIBERAR);
    const h = res!.headers();
    expect(h['referrer-policy']).toBe('no-referrer');
    expect(h['x-robots-tag']).toBe('noindex, nofollow');
    await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

  test('o token sai da barra de endereços e recarregar mostra o aviso', async ({ page }) => {
    await comSessao(page);
    await page.goto(LIBERAR);
    await expect(page.getByRole('heading', { name: 'Liberar certificado' })).toBeVisible();
    await expect.poll(() => page.url()).not.toContain(TOKEN);
    expect(new URL(page.url()).pathname).toBe('/certificado/liberar');
    await page.reload();
    await expect(page.getByText('Abra o link que você recebeu na tela de resultado')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ir para o resultado' })).toHaveAttribute('href', '/resultado');
  });

  test('token malformado mostra mensagem e não chama a API', async ({ page }) => {
    await comSessao(page);
    let chamadas = 0;
    await page.route('**/api/certificates/release', (route) => {
      chamadas += 1;
      return route.fulfill({ status: 200, json: { code: CODES.valid } });
    });
    await page.goto(`${BASE}#curto`);
    await expect(page.getByText('Abra o link que você recebeu')).toBeVisible();
    await expect(page.getByLabel('Código de liberação')).toHaveCount(0);
    expect(chamadas).toBe(0);
  });

  test('código errado mostra as tentativas restantes; o POST não leva Referer', async ({ page }) => {
    await comSessao(page);
    let corpo: unknown;
    let referer: string | undefined;
    await page.route('**/api/certificates/release', (route) => {
      corpo = route.request().postDataJSON();
      referer = route.request().headers()['referer'];
      return route.fulfill(erroRelease(422, 'INVALID_RELEASE_CODE', { remainingAttempts: 3 }));
    });
    await page.goto(LIBERAR);
    // minúsculas, espaços e sem hífens: a tela normaliza
    await page.getByLabel('Código de liberação').fill('abcd efgh jkmn');
    await page.getByRole('button', { name: 'Liberar certificado' }).click();
    await expect(page.getByText('Código incorreto. Restam 3 tentativas.')).toBeVisible();
    expect(corpo).toEqual({ token: TOKEN, code: 'ABCD-EFGH-JKMN' });
    expect(referer).toBeUndefined();
  });

  test('422 sem details mostra só "Código incorreto."', async ({ page }) => {
    await comSessao(page);
    await page.route('**/api/certificates/release', (route) =>
      route.fulfill(erroRelease(422, 'INVALID_RELEASE_CODE')),
    );
    await page.goto(LIBERAR);
    await page.getByLabel('Código de liberação').fill('ABCD-EFGH-JKMN');
    await page.getByRole('button', { name: 'Liberar certificado' }).click();
    await expect(page.locator('.cp-alert')).toHaveText(/^!?\s*Código incorreto\.$/);
  });

  test('código com formato errado não chama a API', async ({ page }) => {
    await comSessao(page);
    let chamadas = 0;
    await page.route('**/api/certificates/release', (route) => {
      chamadas += 1;
      return route.fulfill({ status: 200, json: { code: CODES.valid } });
    });
    await page.goto(LIBERAR);
    await page.getByLabel('Código de liberação').fill('curto');
    await page.getByRole('button', { name: 'Liberar certificado' }).click();
    await expect(page.getByText('Confira o código')).toBeVisible();
    expect(chamadas).toBe(0);
  });

  test('código certo vai para /verify/{code} e o token não fica no histórico', async ({ page }) => {
    await comSessao(page);
    await mockChaves(page);
    await page.route('**/api/certificates/release', async (route) => {
      await new Promise((r) => setTimeout(r, 150)); // dá tempo de tentar o duplo clique
      return route.fulfill({ status: 200, json: { code: CODES.valid } });
    });
    let chamadas = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/api/certificates/release')) chamadas += 1;
    });
    await page.goto(LIBERAR);
    await page.getByLabel('Código de liberação').fill('ABCD-EFGH-JKMN');
    const botao = page.getByRole('button', { name: 'Liberar certificado' });
    await botao.click();
    await botao.click({ force: true, noWaitAfter: true }).catch(() => undefined);
    await expect(page).toHaveURL(`/verify/${CODES.valid}`);
    expect(chamadas).toBe(1);
    await expect(page.getByTestId('seal')).toHaveText(/Válido/);
  });

  test('410 mostra expirado com link para /resultado', async ({ page }) => {
    await comSessao(page);
    await page.route('**/api/certificates/release', (route) =>
      route.fulfill(erroRelease(410, 'RELEASE_EXPIRED')),
    );
    await page.goto(LIBERAR);
    await page.getByLabel('Código de liberação').fill('ABCD-EFGH-JKMN');
    await page.getByRole('button', { name: 'Liberar certificado' }).click();
    await expect(page.getByText('Este link expirou.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Gerar novo link e código' })).toHaveAttribute('href', '/resultado');
  });

  test('410 bloqueado por tentativas mostra a mensagem própria com link para /resultado', async ({ page }) => {
    await comSessao(page);
    await page.route('**/api/certificates/release', (route) =>
      route.fulfill(erroRelease(410, 'RELEASE_LOCKED')),
    );
    await page.goto(LIBERAR);
    await page.getByLabel('Código de liberação').fill('ABCD-EFGH-JKMN');
    await page.getByRole('button', { name: 'Liberar certificado' }).click();
    await expect(page.getByText('Este link foi bloqueado por excesso de tentativas.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Gerar novo link e código' })).toHaveAttribute('href', '/resultado');
  });

  test('409 já usado e 429 aguarde', async ({ page }) => {
    await comSessao(page);
    let status = 409;
    await page.route('**/api/certificates/release', (route) =>
      route.fulfill(erroRelease(status, status === 409 ? 'RELEASE_ALREADY_USED' : 'RATE_LIMITED')),
    );
    await page.goto(LIBERAR);
    await page.getByLabel('Código de liberação').fill('ABCD-EFGH-JKMN');
    await page.getByRole('button', { name: 'Liberar certificado' }).click();
    await expect(page.getByText('Este link já foi usado')).toBeVisible();
    status = 429;
    await page.getByRole('button', { name: 'Liberar certificado' }).click();
    await expect(page.getByText(/Aguarde/)).toBeVisible();
  });

  test('axe sem violações serious/critical', async ({ page }) => {
    await comSessao(page);
    await page.goto(LIBERAR);
    await expect(page.getByLabel('Código de liberação')).toBeVisible();
    expect(await axeGraves(page)).toEqual([]);
  });
});

test('a fake-api responde com x-fake-api (o servidor do Next nunca fala com a API real)', async ({ request }) => {
  const res = await request.get(`http://127.0.0.1:${process.env.E2E_FAKE_API_PORT ?? 4123}/verify/${CODES.valid}`);
  expect(res.headers()['x-fake-api']).toBe('1');
  const miss = await request.get(`http://127.0.0.1:${process.env.E2E_FAKE_API_PORT ?? 4123}/qualquer`);
  expect(miss.status()).toBe(404);
  expect(miss.headers()['x-fake-api']).toBe('1');
});

const FAKE_API = `http://127.0.0.1:${process.env.E2E_FAKE_API_PORT ?? 4123}`;
const proxyHeaders = { 'x-proxy-auth': E2E_PROXY_SECRET, 'x-client-ip': '203.0.113.7' };

test.describe('fake-api imita as regras da API real em /verify/:code', () => {
  const get = (request: import('@playwright/test').APIRequestContext, code: string, headers: Record<string, string>) =>
    request.get(`${FAKE_API}/verify/${encodeURIComponent(code)}`, { headers });

  test('com o segredo e o IP do proxy: 200', async ({ request }) => {
    expect((await get(request, CODES.valid, proxyHeaders)).status()).toBe(200);
  });

  for (const [nome, headers] of [
    ['sem nenhum header', {}],
    ['sem x-proxy-auth', { 'x-client-ip': '203.0.113.7' }],
    ['x-proxy-auth errado', { ...proxyHeaders, 'x-proxy-auth': 'outro-segredo' }],
    ['sem x-client-ip', { 'x-proxy-auth': E2E_PROXY_SECRET }],
    ['x-client-ip inválido', { ...proxyHeaders, 'x-client-ip': 'não-é-ip' }],
    ['x-client-ip com lista de IPs', { ...proxyHeaders, 'x-client-ip': '203.0.113.7, 198.51.100.1' }],
    ['x-client-ip IPv4 fora de faixa', { ...proxyHeaders, 'x-client-ip': '999.1.1.1' }],
  ] as const) {
    test(`${nome}: 403 PROXY_REQUIRED`, async ({ request }) => {
      const res = await get(request, CODES.valid, headers);
      expect(res.status()).toBe(403);
      expect((((await res.json()) as { error: { code: string } }).error.code)).toBe('PROXY_REQUIRED');
    });
  }

  test('IPv6 válido em x-client-ip: 200', async ({ request }) => {
    expect((await get(request, CODES.valid, { ...proxyHeaders, 'x-client-ip': '2001:db8::1' })).status()).toBe(200);
  });

  for (const code of ['abc', 'TLFS26-DMV2-9GQY-5CKE', 'x'.repeat(65)]) {
    test(`código malformado ${code.slice(0, 22)}: 400 INVALID_CODE`, async ({ request }) => {
      const res = await get(request, code, proxyHeaders);
      expect(res.status()).toBe(400);
      expect((((await res.json()) as { error: { code: string } }).error.code)).toBe('INVALID_CODE');
    });
  }

  test('código válido e desconhecido continua 404', async ({ request }) => {
    const res = await get(request, CODES.unknown, proxyHeaders);
    expect(res.status()).toBe(404);
    expect((((await res.json()) as { error: { code: string } }).error.code)).toBe('NOT_FOUND');
  });
});

test('/login (para onde a liberação sem sessão vai) tem a meta referrer no-referrer', async ({ page }) => {
  await page.goto(`/login?next=${encodeURIComponent(BASE)}`);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
});

test.describe('verificação pública', () => {
  test.beforeEach(async ({ page }) => mockChaves(page));

  test('payload com outro código: Assinatura inválida e sem selo Válido', async ({ page }) => {
    await page.goto(`/verify/${CODES.codeMismatch}`);
    await expect(page.getByRole('alert').filter({ hasText: 'Assinatura inválida' }).first()).toBeVisible();
    await expect(page.getByTestId('seal')).not.toHaveText(/Válido/);
    await expect(page.getByText('Assinatura verificada no seu navegador')).toHaveCount(0);
  });

  test('keyId do envelope diferente do keyId assinado: Assinatura inválida e sem selo Válido', async ({ page }) => {
    await page.goto(`/verify/${CODES.keyMismatch}`);
    await expect(page.getByRole('alert').filter({ hasText: 'Assinatura inválida' }).first()).toBeVisible();
    await expect(page.getByTestId('seal')).not.toHaveText(/Válido/);
  });

  test('chave aposentada: confere, mas avisa e não mostra o ✓', async ({ page }) => {
    await page.unroute('**/.well-known/cert-keys.json');
    await mockChaves(page, { active: false });
    await page.goto(`/verify/${CODES.valid}`);
    await expect(page.getByText('Assinatura confere, mas foi feita com uma chave aposentada')).toBeVisible();
    await expect(page.getByText('✓', { exact: false }).filter({ hasText: 'verificada' })).toHaveCount(0);
  });

  test('falha ao buscar a chave pública: mensagem própria, não "Assinatura inválida"', async ({ page }) => {
    await page.unroute('**/.well-known/cert-keys.json');
    await mockChaves(page, { fail: true });
    await page.goto(`/verify/${CODES.valid}`);
    await expect(page.getByText('Não foi possível buscar a chave pública para conferir')).toBeVisible();
    await expect(page.getByText('Assinatura inválida')).toHaveCount(0);
  });

  test('chave do keyId assinado ausente da lista: assinatura inválida', async ({ page }) => {
    await page.unroute('**/.well-known/cert-keys.json');
    await page.route('**/.well-known/cert-keys.json', (route) =>
      route.fulfill({ status: 200, json: { keys: [] } }),
    );
    await page.goto(`/verify/${CODES.valid}`);
    await expect(page.getByRole('alert').filter({ hasText: 'Assinatura inválida' })).toBeVisible();
  });

  test('evidências conferidas: hash do payload assinado bate', async ({ page }) => {
    await page.goto(`/verify/${CODES.valid}`);
    await expect(page.getByText('Evidências conferidas ✓')).toBeVisible();
    await expect(page.getByText('não fazem parte dos dados assinados')).toHaveCount(0);
    await expect(page.getByText('Evidências divergentes')).toHaveCount(0);
  });

  test('evidência adulterada: alerta de divergência e sem selo Válido', async ({ page }) => {
    await page.goto(`/verify/${CODES.evidenceTampered}`);
    await expect(page.getByRole('alert').filter({ hasText: 'Evidências divergentes' }).first()).toBeVisible();
    await expect(page.getByTestId('seal')).not.toHaveText(/Válido/);
    await expect(page.getByText('Evidências conferidas')).toHaveCount(0);
    // o navegador também confere: sem o ✓ e com o alerta de divergência dele
    await expect(page.getByText('Assinatura verificada no seu navegador')).toHaveCount(0);
    await expect(page.getByRole('alert').filter({ hasText: 'no seu navegador, o hash das evidências' })).toBeVisible();
  });

  test('chave aposentada depois da emissão: válido, com a nota da data', async ({ page }) => {
    await page.unroute('**/.well-known/cert-keys.json');
    await mockChaves(page, { active: false, retiredAt: '2026-12-20T12:00:00.000Z' });
    await page.goto(`/verify/${CODES.valid}`);
    await expect(page.getByTestId('seal')).toHaveText(/Válido/);
    await expect(page.getByText('uma chave aposentada em 20 de dezembro de 2026')).toBeVisible();
    await expect(page.getByText('Assinatura inválida')).toHaveCount(0);
  });

  test('emitido depois da aposentadoria da chave: assinatura inválida', async ({ page }) => {
    await page.unroute('**/.well-known/cert-keys.json');
    await mockChaves(page, { active: false, retiredAt: '2026-12-01T00:00:00.000Z' });
    await page.goto(`/verify/${CODES.valid}`);
    await expect(page.getByRole('alert').filter({ hasText: 'Assinatura inválida' })).toBeVisible();
    await expect(page.getByText('Assinatura verificada no seu navegador')).toHaveCount(0);
  });

  test('válido: selo, dados e assinatura conferida no navegador', async ({ page }) => {
    await page.goto(`/verify/${CODES.valid}?m=qr`);
    await expect(page.getByTestId('seal')).toHaveText(/Válido/);
    await expect(page.getByRole('heading', { level: 1, name: 'Ada Lovelace' })).toBeVisible();
    await expect(page.getByText('Full Stack Engineer')).toBeVisible();
    await expect(page.getByText('Assinatura verificada no seu navegador ✓')).toBeVisible();
    await expect(page.getByText('Verificado 3 vezes')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Baixar PDF' })).toHaveAttribute(
      'href',
      `/api/certificates/${CODES.valid}/pdf`,
    );
    const repo = page.getByRole('link', { name: 'github.com/ada/desafio-pratico' });
    await expect(repo).toHaveAttribute('rel', 'noopener noreferrer');
    // trecho da entrevista é texto, nunca HTML
    await expect(page.getByText('Uso retentativas com <b>backoff</b> e fila morta.')).toBeVisible();
    await page.getByText('Ver dados assinados').click();
    await expect(page.locator('details pre').first()).toContainText('"holder":"Ada Lovelace"');
  });

  test('signatureValid:false da API aparece já no HTML do servidor', async ({ request }) => {
    const res = await request.get(`/verify/${CODES.badSignature}`);
    expect(await res.text()).toContain('Assinatura inválida');
  });

  test('signatureValid:false com hash batendo: sem "Evidências conferidas ✓"', async ({ page }) => {
    await page.goto(`/verify/${CODES.badSignature}`);
    await expect(
      page.getByRole('alert').filter({ hasText: 'Assinatura inválida: não é possível conferir as evidências.' }),
    ).toBeVisible();
    await expect(page.getByText('Evidências conferidas')).toHaveCount(0);
    await expect(page.getByTestId('seal')).not.toHaveText(/Válido/);
  });

  test('chave inativa sem data de aposentadoria: nota sem data e sem o ✓', async ({ page }) => {
    await page.unroute('**/.well-known/cert-keys.json');
    await mockChaves(page, { active: false, retiredAt: null });
    await page.goto(`/verify/${CODES.valid}`);
    await expect(page.getByText('Assinatura confere, mas foi feita com uma chave aposentada.')).toBeVisible();
  });

  test('caminho feliz: o navegador confere assinatura e evidências (✓ do cliente)', async ({ page }) => {
    await page.goto(`/verify/${CODES.valid}`);
    await expect(page.getByRole('status').filter({ hasText: 'Assinatura verificada no seu navegador ✓' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Evidências conferidas ✓' })).toBeVisible();
  });

  test('signatureValid:false: alerta em destaque', async ({ page }) => {
    await page.goto(`/verify/${CODES.badSignature}`);
    await expect(page.getByRole('alert').filter({ hasText: 'Assinatura inválida' }).first()).toBeVisible();
  });

  test('payload adulterado com a assinatura original: o navegador acusa', async ({ page }) => {
    await page.goto(`/verify/${CODES.tampered}`);
    await expect(
      page.getByRole('alert').filter({ hasText: 'Assinatura inválida: este certificado' }),
    ).toBeVisible();
    await expect(page.getByText('Assinatura verificada no seu navegador')).toHaveCount(0);
  });

  test('revogado mostra o selo e o motivo', async ({ page }) => {
    await page.goto(`/verify/${CODES.revoked}`);
    await expect(page.getByTestId('seal')).toHaveText(/Revogado/);
    await expect(page.getByText('Fraude comprovada na entrevista')).toBeVisible();
  });

  test('navegador sem Ed25519 avisa', async ({ page }) => {
    await page.addInitScript(() => {
      const orig = crypto.subtle.importKey.bind(crypto.subtle);
      crypto.subtle.importKey = ((fmt: string, ...rest: unknown[]) => {
        if (rest.length && (rest[1] as { name?: string })?.name === 'Ed25519') {
          return Promise.reject(new DOMException('no', 'NotSupportedError'));
        }
        return (orig as (...a: unknown[]) => Promise<CryptoKey>)(fmt, ...rest);
      }) as typeof crypto.subtle.importKey;
    });
    await page.goto(`/verify/${CODES.valid}`);
    await expect(page.getByText('Seu navegador não confere assinaturas Ed25519')).toBeVisible();
  });

  for (const [nome, code] of [
    ['inexistente', CODES.unknown],
    ['malformado', 'abc'],
  ] as const) {
    test(`código ${nome} mostra o campo para digitar de novo e a busca funciona`, async ({ page }) => {
      await page.goto(`/verify/${code}`);
      await expect(page.getByRole('heading', { name: 'Certificado não encontrado' })).toBeVisible();
      await page.getByLabel('Código do certificado').fill(CODES.valid);
      await page.getByRole('button', { name: 'Verificar certificado' }).click();
      await expect(page).toHaveURL(`/verify/${CODES.valid}`);
      await expect(page.getByTestId('seal')).toHaveText(/Válido/);
    });
  }

  test('código malformado (a API responde 400 INVALID_CODE) mostra a mensagem de código inválido', async ({ page }) => {
    await page.goto('/verify/TLFS26-DMV2-9GQY-5CKE'); // dígito verificador errado
    await expect(page.getByRole('heading', { name: 'Certificado não encontrado' })).toBeVisible();
    await expect(page.getByText('Não achamos nenhum certificado com esse código.')).toBeVisible();
    await expect(page.getByTestId('seal')).toHaveCount(0);
  });

  test('/verify sem código mostra só o campo', async ({ page }) => {
    await page.goto('/verify');
    await expect(page.getByRole('heading', { name: 'Verificar certificado' })).toBeVisible();
    await expect(page.getByLabel('Código do certificado')).toBeVisible();
  });

  test('sem scroll horizontal', async ({ page }) => {
    await page.goto(`/verify/${CODES.valid}`);
    await expect(page.getByText('Assinatura verificada no seu navegador ✓')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  for (const [nome, path] of [
    ['válido', `/verify/${CODES.valid}`],
    ['revogado', `/verify/${CODES.revoked}`],
    ['evidência adulterada', `/verify/${CODES.evidenceTampered}`],
    ['não encontrado', `/verify/${CODES.unknown}`],
    ['índice', '/verify'],
  ] as const) {
    test(`axe sem serious/critical: ${nome}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      if (nome === 'válido') await expect(page.getByText('Assinatura verificada no seu navegador ✓')).toBeVisible();
      expect(await axeGraves(page)).toEqual([]);
    });
  }
});
