import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { disconnectTestPrisma } from './factories';

const SECRET = 'segredo-do-proxy-de-teste-com-32-caracteres-ok';

async function boot(secret: string | undefined): Promise<{ app: INestApplication; http: Server; restore: () => void }> {
  const previous = process.env.PROXY_SHARED_SECRET;
  if (secret) process.env.PROXY_SHARED_SECRET = secret;
  else delete process.env.PROXY_SHARED_SECRET;
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  return {
    app,
    http: app.getHttpServer() as Server,
    restore: () => {
      if (previous === undefined) delete process.env.PROXY_SHARED_SECRET;
      else process.env.PROXY_SHARED_SECRET = previous;
    },
  };
}

describe('IP do throttle via x-client-ip (e2e, ADR 0020)', () => {
  let current: Awaited<ReturnType<typeof boot>> | undefined;
  afterEach(async () => {
    current?.restore();
    await current?.app.close();
    current = undefined;
  });
  afterAll(disconnectTestPrisma);

  const attempt = (http: Server, clientIp: string | undefined, withSecret: boolean) => {
    let r = request(http).post('/auth/login').send({ email: 'ninguem@example.com', password: 'senha-errada-999' });
    if (withSecret) r = r.set('x-proxy-auth', SECRET);
    if (clientIp) r = r.set('x-client-ip', clientIp);
    return r;
  };

  it('com segredo: x-client-ip diferentes têm contadores separados', async () => {
    current = await boot(SECRET);
    for (let i = 0; i < 10; i++) expect((await attempt(current.http, '203.0.113.10', true)).status).toBe(401);
    expect((await attempt(current.http, '203.0.113.10', true)).status).toBe(429);
    expect((await attempt(current.http, '203.0.113.11', true)).status).toBe(401);
  });

  it('com segredo: x-client-ip inválido cai para o IP do socket (um só contador)', async () => {
    current = await boot(SECRET);
    for (let i = 0; i < 10; i++) expect((await attempt(current.http, `lixo-${i}`, true)).status).toBe(401);
    expect((await attempt(current.http, 'outro-lixo', true)).status).toBe(429);
  });

  it('sem segredo (dev/test): x-client-ip é ignorado', async () => {
    current = await boot(undefined);
    for (let i = 0; i < 10; i++) expect((await attempt(current.http, `198.51.100.${i + 1}`, false)).status).toBe(401);
    expect((await attempt(current.http, '198.51.100.200', false)).status).toBe(429);
  });
});
