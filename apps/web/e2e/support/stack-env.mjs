// Endereços da stack real do E2E (api + jobs + web + GitHub falso). Portas fixas, fora das de dev
// (web 3000, api 4000) e das do E2E mockado (web 3123, API falsa 4123).
import process from 'node:process';
import { URL } from 'node:url';

export const E2E_STACK = Object.freeze({
  webPort: 3124,
  apiPort: 4124,
  githubPort: 4125,
});

export const E2E_WEB_URL = `http://localhost:${E2E_STACK.webPort}`;
export const E2E_API_URL = `http://127.0.0.1:${E2E_STACK.apiPort}`;
export const E2E_GITHUB_URL = `http://127.0.0.1:${E2E_STACK.githubPort}`;

// Banco e Redis só do E2E: nunca os de dev (code_pioneers, Redis 0) nem o dos testes da API (code_pioneers_test).
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/code_pioneers_e2e';
export const E2E_REDIS_URL = process.env.E2E_REDIS_URL ?? 'redis://localhost:6379/14';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Falha cedo se a URL não for de um banco de E2E local: o preparo da stack apaga o schema inteiro.
 * Devolve o nome do banco. A mensagem nunca inclui a URL (pode ter senha).
 */
export function assertE2eDatabase(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('E2E_DATABASE_URL inválida (valor omitido).');
  }
  const name = decodeURIComponent(url.pathname.slice(1));
  if (!/^postgres(ql)?:$/.test(url.protocol) || !LOCAL_HOSTS.has(url.hostname)) {
    throw new Error('E2E_DATABASE_URL precisa ser um Postgres local (localhost/127.0.0.1).');
  }
  if (!/^[a-z0-9_]+_e2e$/.test(name)) {
    throw new Error(
      `E2E_DATABASE_URL precisa apontar para um banco terminado em "_e2e" (recebido: "${name}"). ` +
        'O E2E apaga e recria o schema: nunca use o banco de dev nem o dos testes da API.',
    );
  }
  return name;
}

/** Mesmo cuidado para o Redis: o preparo faz FLUSHDB, então o índice 0 (o de dev) é recusado. */
export function assertE2eRedis(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('E2E_REDIS_URL inválida (valor omitido).');
  }
  const db = Number(url.pathname.slice(1) || '0');
  if (
    url.protocol !== 'redis:' ||
    !LOCAL_HOSTS.has(url.hostname) ||
    !Number.isInteger(db) ||
    db === 0
  ) {
    throw new Error(
      'E2E_REDIS_URL precisa ser um Redis local com índice de banco próprio (ex.: redis://localhost:6379/14).',
    );
  }
  return db;
}
