// Sobe a stack REAL do E2E da jornada: banco e Redis só do E2E (zerados), migrations, seed, GitHub falso,
// api e jobs (build de produção, AI_MODE=mock). Chamado pelo webServer do playwright.config.ts.
// Nada aqui fala com a internet: a IA é mock e o GitHub é o servidor falso local.
import { spawn, spawnSync } from 'node:child_process';
import console from 'node:console';
import { generateKeyPairSync } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import { E2E_PROXY_SECRET } from '../proxy-secret.mjs';
import { startFakeGithub } from './fake-github.mjs';
import {
  E2E_DATABASE_URL,
  E2E_GITHUB_URL,
  E2E_REDIS_URL,
  E2E_STACK,
  E2E_WEB_URL,
  assertE2eDatabase,
  assertE2eRedis,
} from './stack-env.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const apiDir = join(repoRoot, 'apps', 'api');
const requireFromApi = createRequire(join(apiDir, 'package.json'));

const log = (msg) => console.log(`[e2e-stack] ${msg}`);

function run(cmd, args, opts) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (r.status !== 0) throw new Error(`${opts.label} falhou (código ${r.status ?? r.signal})`);
}

async function resetDatabase(dbName) {
  const { Client } = requireFromApi('pg');
  const admin = new URL(E2E_DATABASE_URL);
  admin.pathname = '/postgres';
  const server = new Client({ connectionString: admin.toString() });
  await server.connect();
  try {
    const { rowCount } = await server.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      dbName,
    ]);
    // O nome já passou por /^[a-z0-9_]+_e2e$/: seguro como identificador.
    if (rowCount === 0) await server.query(`CREATE DATABASE "${dbName}"`);
  } finally {
    await server.end();
  }
  const db = new Client({ connectionString: E2E_DATABASE_URL });
  await db.connect();
  try {
    await db.query('DROP SCHEMA IF EXISTS public CASCADE');
    await db.query('CREATE SCHEMA public');
  } finally {
    await db.end();
  }
}

async function flushRedis() {
  const Redis = requireFromApi('ioredis');
  const RedisCtor = Redis.default ?? Redis;
  const redis = new RedisCtor(E2E_REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
  await redis.connect();
  try {
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }
}

async function main() {
  const dbName = assertE2eDatabase(E2E_DATABASE_URL);
  assertE2eRedis(E2E_REDIS_URL);

  // Chave Ed25519 só desta execução: fica em memória e vai para os filhos pelo ambiente. Nunca é gravada nem impressa.
  const { privateKey } = generateKeyPairSync('ed25519');
  const env = {
    ...process.env,
    // Tudo explícito: o loadDevEnv da api nunca sobrescreve o que já está definido, então nada do .env vaza para cá.
    NODE_ENV: 'test',
    DATABASE_URL: E2E_DATABASE_URL,
    REDIS_URL: E2E_REDIS_URL,
    PORT: String(E2E_STACK.apiPort),
    PUBLIC_WEB_URL: E2E_WEB_URL,
    CONTENT_DIR: join(repoRoot, 'content'),
    JWT_SECRET: 'e2e-segredo-de-sessao-so-de-teste-7Hq2xV9pLm4R',
    COOKIE_SECURE: 'false',
    TRUST_PROXY: '',
    PROXY_SHARED_SECRET: E2E_PROXY_SECRET,
    AI_MODE: 'mock',
    AI_MODEL: '',
    GEMINI_API_KEY: '',
    GITHUB_TOKEN: '',
    GITHUB_API_URL: E2E_GITHUB_URL,
    VARIANT_SECRET: 'e2e-segredo-da-variante-so-de-teste-Kd81',
    IP_HASH_SALT: 'e2e-sal-do-ip-so-de-teste',
    CERT_SIGNING_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    CERT_SIGNING_KEY_ID: 'e2e-key',
    SEED_ADMIN_EMAIL: '',
    SEED_ADMIN_PASSWORD: '',
  };

  log('build da api');
  run('pnpm', ['--filter', 'api', 'build'], {
    cwd: repoRoot,
    env,
    shell: process.platform === 'win32',
    label: 'build da api',
  });

  log(`zerando o banco ${dbName} e o Redis do E2E`);
  await resetDatabase(dbName);
  await flushRedis();

  log('migrations');
  const prismaCli = requireFromApi.resolve('prisma/build/index.js');
  run(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: apiDir,
    env,
    label: 'prisma migrate deploy',
  });

  log('seed das 3 trilhas');
  run(process.execPath, ['--disable-warning=ExperimentalWarning', 'dist/main-seed.js'], {
    cwd: apiDir,
    env,
    label: 'seed',
  });

  // O GitHub falso sobe ANTES dos filhos: se a porta estiver ocupada, nada fica órfão segurando a :4124.
  const github = await startFakeGithub(E2E_STACK.githubPort);
  const children = [];

  let stopping = false;
  const stop = (code) => {
    if (stopping) return;
    stopping = true;
    for (const c of children) if (c.exitCode === null && c.signalCode === null) c.kill();
    github.close();
    process.exitCode = code;
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => stop(0));
  // Qualquer erro inesperado daqui em diante derruba a stack inteira, filhos incluídos.
  for (const ev of ['uncaughtException', 'unhandledRejection']) {
    process.on(ev, (err) => {
      console.error(
        `[e2e-stack] erro inesperado: ${err instanceof Error ? err.message : 'erro desconhecido'}`,
      );
      stop(1);
    });
  }

  for (const entry of ['main.js', 'main-jobs.js']) {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', `dist/${entry}`], {
      cwd: apiDir,
      env,
      stdio: 'inherit',
    });
    children.push(child);
    // Se a api ou os jobs caírem (ou nem subirem), a stack inteira cai: o Playwright vê o erro em vez do timeout.
    child.on('error', (err) => {
      console.error(`[e2e-stack] ${entry} não subiu: ${err.message}`);
      stop(1);
    });
    child.on('exit', (code, signal) => {
      if (!stopping) {
        console.error(
          `[e2e-stack] processo filho saiu (código ${code ?? signal}); derrubando a stack`,
        );
        stop(1);
      }
    });
  }
  log(`api em :${E2E_STACK.apiPort}, jobs e GitHub falso em :${E2E_STACK.githubPort}`);
}

main().catch((err) => {
  // Só a mensagem: o objeto do erro pode carregar a URL do banco.
  console.error(`[e2e-stack] falhou: ${err instanceof Error ? err.message : 'erro desconhecido'}`);
  process.exit(1);
});
