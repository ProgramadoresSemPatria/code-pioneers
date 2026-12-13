import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { disconnectTestPrisma } from './factories';

const SECRET = 'segredo-do-proxy-de-teste-com-32-caracteres-ok';

describe('PROXY_SHARED_SECRET (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  const previous = process.env.PROXY_SHARED_SECRET;

  beforeAll(async () => {
    process.env.PROXY_SHARED_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    if (previous === undefined) delete process.env.PROXY_SHARED_SECRET;
    else process.env.PROXY_SHARED_SECRET = previous;
    await app.close();
    await disconnectTestPrisma();
  });

  const login = () =>
    request(http).post('/auth/login').set('X-Forwarded-For', '10.250.0.1').send({ email: 'x@y.com', password: 'senha-forte-123' });

  it('/auth/login sem header: 403 PROXY_REQUIRED', async () => {
    const res = await login();
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: { code: 'PROXY_REQUIRED', message: 'Acesso permitido só pelo site.' } });
  });

  it('header errado: 403', async () => {
    expect((await login().set('x-proxy-auth', 'errado')).status).toBe(403);
  });

  it('header certo: passa do middleware (credenciais inválidas = 401)', async () => {
    const res = await login().set('x-proxy-auth', SECRET);
    expect(res.status).toBe(401);
  });

  it('GET /health fica liberado', async () => {
    expect((await request(http).get('/health')).status).toBe(200);
  });
});
