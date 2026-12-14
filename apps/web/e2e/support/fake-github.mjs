// GitHub falso só para o E2E da jornada: o GithubClient da api aponta para cá via GITHUB_API_URL.
// Serve UM repositório público de exemplo, só por GET, nas 4 rotas que o cliente usa. Nunca fala com o GitHub real.
import { Buffer } from 'node:buffer';
import { createServer } from 'node:http';
import { URL } from 'node:url';

export const FAKE_REPO = Object.freeze({
  owner: 'pioneira-e2e',
  repo: 'api-tarefas',
  branch: 'main',
});
export const FAKE_REPO_URL = `https://github.com/${FAKE_REPO.owner}/${FAKE_REPO.repo}`;
const SHA = 'e2e0000000000000000000000000000000000001';

// Repositório pequeno e coerente com o desafio Full Stack (API REST com autenticação e testes).
const FILES = {
  'README.md': [
    '# API de tarefas',
    '',
    'API REST de tarefas com cadastro, login por sessão e Postgres.',
    '',
    '## Como rodar',
    '',
    '1. `docker compose up -d`',
    '2. `cp .env.example .env` e preencha `DATABASE_URL`',
    '3. `npm install && npm test && npm start`',
    '',
  ].join('\n'),
  'package.json': JSON.stringify(
    {
      name: 'api-tarefas',
      private: true,
      scripts: { start: 'node dist/server.js', test: 'vitest run' },
      dependencies: { express: '5.1.0', pg: '8.16.0', argon2: '0.44.0' },
      devDependencies: { vitest: '3.2.0' },
    },
    null,
    2,
  ),
  'src/server.ts': [
    "import express from 'express';",
    "import { tarefas } from './tarefas/rotas';",
    '',
    'const app = express();',
    'app.use(express.json());',
    "app.use('/tarefas', tarefas);",
    'app.listen(Number(process.env.PORT ?? 3000));',
    '',
  ].join('\n'),
  'src/tarefas/rotas.ts': [
    "import { Router } from 'express';",
    "import { listarTarefas, criarTarefa } from '../db/repository';",
    '',
    'export const tarefas = Router();',
    "tarefas.get('/', async (req, res) => res.json(await listarTarefas(req.session.userId)));",
    "tarefas.post('/', async (req, res) => {",
    "  if (typeof req.body?.titulo !== 'string' || req.body.titulo.trim() === '') {",
    "    return res.status(422).json({ error: { code: 'TITULO_OBRIGATORIO' } });",
    '  }',
    '  res.status(201).json(await criarTarefa(req.session.userId, req.body.titulo.trim()));',
    '});',
    '',
  ].join('\n'),
  'src/db/repository.ts': [
    "import { Pool } from 'pg';",
    '',
    'const pool = new Pool({ connectionString: process.env.DATABASE_URL });',
    '',
    '// Sempre com parâmetros: nada de concatenar texto do usuário no SQL.',
    'export async function listarTarefas(userId: string) {',
    "  const r = await pool.query('SELECT id, titulo FROM tarefas WHERE user_id = $1 ORDER BY id', [userId]);",
    '  return r.rows;',
    '}',
    '',
    'export async function criarTarefa(userId: string, titulo: string) {',
    "  const r = await pool.query('INSERT INTO tarefas (user_id, titulo) VALUES ($1, $2) RETURNING id, titulo', [userId, titulo]);",
    '  return r.rows[0];',
    '}',
    '',
  ].join('\n'),
  'test/tarefas.test.ts': [
    "import { describe, expect, it } from 'vitest';",
    '',
    "describe('POST /tarefas', () => {",
    "  it('recusa título vazio com 422', async () => {",
    "    const res = await fetch('http://localhost:3000/tarefas', { method: 'POST', body: '{}' });",
    '    expect(res.status).toBe(422);',
    '  });',
    '});',
    '',
  ].join('\n'),
};

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const notFound = (res) => json(res, 404, { message: 'Not Found' });

/**
 * Sobe o servidor em 127.0.0.1:`port`. Resolve com o `http.Server` (para fechar no fim) só quando a porta está
 * ouvindo; rejeita se ela não abrir (ex.: EADDRINUSE), para quem chama não seguir com um GitHub inexistente.
 */
export function startFakeGithub(port) {
  const base = `/repos/${FAKE_REPO.owner}/${FAKE_REPO.repo}`;
  const server = createServer((req, res) => {
    if (req.method !== 'GET') return json(res, 405, { message: 'Method Not Allowed' });
    const url = new URL(req.url ?? '/', 'http://fake-github');
    const path = url.pathname;
    if (path === base) return json(res, 200, { private: false, default_branch: FAKE_REPO.branch });
    if (path === `${base}/commits/${FAKE_REPO.branch}`) return json(res, 200, { sha: SHA });
    if (path === `${base}/git/trees/${SHA}` && url.searchParams.get('recursive') === '1') {
      const tree = Object.entries(FILES).map(([p, content]) => ({
        type: 'blob',
        path: p,
        size: Buffer.byteLength(content),
      }));
      return json(res, 200, { sha: SHA, tree, truncated: false });
    }
    const prefix = `${base}/contents/`;
    if (path.startsWith(prefix) && url.searchParams.get('ref') === SHA) {
      const file = path.slice(prefix.length).split('/').map(decodeURIComponent).join('/');
      if (Object.hasOwn(FILES, file)) {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
        return res.end(FILES[file]);
      }
    }
    // Qualquer outro repositório é "inexistente ou privado", como o GitHub responde.
    return notFound(res);
  });
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(new Error(`GitHub falso não subiu em :${port} (${err.code ?? err.message})`));
    };
    const onListening = () => {
      server.off('error', onError);
      resolve(server);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}
