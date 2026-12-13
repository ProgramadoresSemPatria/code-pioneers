// API falsa só para os E2E: a página /verify busca no SERVIDOR do Next, e page.route não intercepta isso.
// Responde GET /verify/:code com fixtures; qualquer outra rota é 404. Nunca fala com a API real.
import { createServer } from 'node:http';
import process from 'node:process';
import { URL } from 'node:url';
import { E2E_PROXY_SECRET } from './proxy-secret.mjs';
import { normalizeCode, verifyFixture } from './verify-fixtures.mjs';

// Porta fixa e fora da 4000 da API real de dev. Todas as respostas levam x-fake-api: 1 (o E2E confere).
const port = Number(process.env.E2E_FAKE_API_PORT ?? 4123);

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json', 'x-fake-api': '1' });
  res.end(JSON.stringify(body));
};
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
// Um único IPv4 ou IPv6 (sem lista, zona, porta nem colchetes), como o proxy do web envia.
const isSingleIp = (v) => {
  if (typeof v !== 'string' || !v || v.length > 45) return false;
  if (IPV4.test(v)) return true;
  if (!v.includes(':') || !/^[0-9a-fA-F:.]+$/.test(v)) return false;
  try {
    new URL(`http://[${v}]/`);
    return true;
  } catch {
    return false;
  }
};
// Como a API real (ADR 0020): só aceita quem vem pelo proxy do web, com o segredo e o IP do cliente.
const proxyOk = (req) => req.headers['x-proxy-auth'] === E2E_PROXY_SECRET && isSingleIp(req.headers['x-client-ip']);

const notFound = (res) => send(res, 404, { error: { code: 'NOT_FOUND', message: 'não encontrado' } });

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://fake');
  const m = req.method === 'GET' ? /^\/verify\/([^/]+)$/.exec(url.pathname) : null;
  if (!m) return notFound(res); // só /verify/:code existe aqui; o resto é 404 mesmo sem proxy
  if (!proxyOk(req)) {
    return send(res, 403, { error: { code: 'PROXY_REQUIRED', message: 'Acesso permitido só pelo site.' } });
  }
  let raw;
  try {
    raw = decodeURIComponent(m[1]);
  } catch {
    raw = '';
  }
  const code = normalizeCode(raw);
  if (!code) return send(res, 400, { error: { code: 'INVALID_CODE', message: 'Código de certificado inválido.' } });
  const fixture = verifyFixture(code);
  return fixture ? send(res, 200, fixture) : notFound(res);
}).listen(port, '127.0.0.1');
