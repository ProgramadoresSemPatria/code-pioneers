import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { LOGIN_FREE_FAILURES } from '../src/auth/login-backoff';
import { configureApp } from '../src/common/configure-app';
import { createUser, disconnectTestPrisma, getTestPrisma, resetDb } from './factories';

const PASSWORD = 'senha-forte-123';
const WRONG = 'senha-errada-999';
let seq = 0;
/** Um IP novo a cada requisição: o throttle por IP nunca interfere no que se testa aqui. */
const nextIp = (): string => `10.${200 + ((seq >> 16) & 15)}.${(seq >> 8) & 255}.${++seq & 255}`;

describe('atraso progressivo de login por conta (e2e)', () => {
  let app: INestApplication;
  let http: Server;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });
  beforeEach(resetDb);
  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  const login = (email: string, password: string) =>
    request(http).post('/auth/login').set('X-Forwarded-For', nextIp()).send({ email, password });
  const state = (email: string) =>
    getTestPrisma().user.findUniqueOrThrow({ where: { email }, select: { loginFailures: true, loginLockedUntil: true } });

  it('antes do limiar, a senha certa continua entrando', async () => {
    const u = await createUser({ password: PASSWORD });
    for (let i = 0; i < LOGIN_FREE_FAILURES - 1; i++) await login(u.email, WRONG).expect(401);
    expect((await state(u.email)).loginFailures).toBe(LOGIN_FREE_FAILURES - 1);
    expect((await state(u.email)).loginLockedUntil).toBeNull();
    await login(u.email, PASSWORD).expect(200);
    expect(await state(u.email)).toEqual({ loginFailures: 0, loginLockedUntil: null });
  });

  it('após 5 senhas erradas, a senha certa dá 401 durante o atraso; depois do atraso entra e zera o contador', async () => {
    const u = await createUser({ password: PASSWORD });
    for (let i = 0; i < LOGIN_FREE_FAILURES; i++) await login(u.email, WRONG).expect(401);
    const locked = await state(u.email);
    expect(locked.loginFailures).toBe(LOGIN_FREE_FAILURES);
    expect(locked.loginLockedUntil!.getTime()).toBeGreaterThan(Date.now());

    await login(u.email, PASSWORD).expect(401);
    // Tentativa durante o atraso não conta como nova falha (evita travar a vítima indefinidamente).
    expect((await state(u.email)).loginFailures).toBe(LOGIN_FREE_FAILURES);

    await getTestPrisma().user.update({ where: { email: u.email }, data: { loginLockedUntil: new Date(Date.now() - 1000) } });
    const ok = await login(u.email, PASSWORD).expect(200);
    expect(ok.headers['set-cookie']).toBeDefined();
    expect(await state(u.email)).toEqual({ loginFailures: 0, loginLockedUntil: null });
  });

  it('falha logo após o atraso dobra o próximo atraso (1, 2 min...)', async () => {
    const u = await createUser({ password: PASSWORD });
    for (let i = 0; i < LOGIN_FREE_FAILURES; i++) await login(u.email, WRONG).expect(401);
    const first = (await state(u.email)).loginLockedUntil!.getTime() - Date.now();
    expect(first).toBeGreaterThan(30_000);
    expect(first).toBeLessThanOrEqual(60_000);

    await getTestPrisma().user.update({ where: { email: u.email }, data: { loginLockedUntil: new Date(Date.now() - 1000) } });
    await login(u.email, WRONG).expect(401);
    const second = (await state(u.email)).loginLockedUntil!.getTime() - Date.now();
    expect(second).toBeGreaterThan(90_000);
    expect(second).toBeLessThanOrEqual(120_000);
  });

  it('falhas paralelas contam todas (UPDATE atômico)', async () => {
    const u = await createUser({ password: PASSWORD });
    await Promise.all(Array.from({ length: 8 }, () => login(u.email, WRONG)));
    expect((await state(u.email)).loginFailures).toBe(8);
  });

  it('mesma resposta para conta inexistente, senha errada e conta em atraso', async () => {
    const u = await createUser({ password: PASSWORD });
    const missing = await login('nao-existe@example.com', WRONG).expect(401);
    const wrong = await login(u.email, WRONG).expect(401);
    for (let i = 0; i < LOGIN_FREE_FAILURES; i++) await login(u.email, WRONG).expect(401);
    const lockedRight = await login(u.email, PASSWORD).expect(401);
    const lockedWrong = await login(u.email, WRONG).expect(401);
    for (const r of [wrong, lockedRight, lockedWrong]) {
      expect(r.body).toEqual(missing.body);
      expect(r.headers['set-cookie']).toBeUndefined();
    }
    expect((missing.body as { error: { code: string } }).error.code).toBe('INVALID_CREDENTIALS');
  });
});
