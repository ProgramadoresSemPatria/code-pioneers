// API falsa só para os E2E: a página /verify busca no SERVIDOR do Next, e page.route não intercepta isso.
// Responde GET /verify/:code com fixtures; qualquer outra rota é 404. Nunca fala com a API real.
import { createServer } from 'node:http';
import process from 'node:process';
import { URL } from 'node:url';
import { verifyFixture } from './verify-fixtures.mjs';

// Porta fixa e fora da 4000 da API real de dev. Todas as respostas levam x-fake-api: 1 (o E2E confere).
const port = Number(process.env.E2E_FAKE_API_PORT ?? 4123);

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json', 'x-fake-api': '1' });
  res.end(JSON.stringify(body));
};
const notFound = (res) => send(res, 404, { error: { code: 'NOT_FOUND', message: 'não encontrado' } });

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://fake');
  const m = req.method === 'GET' ? /^\/verify\/([^/]+)$/.exec(url.pathname) : null;
  if (!m) return notFound(res);
  const code = decodeURIComponent(m[1]);
  const fixture = verifyFixture(code);
  return fixture ? send(res, 200, fixture) : notFound(res);
}).listen(port, '127.0.0.1');
