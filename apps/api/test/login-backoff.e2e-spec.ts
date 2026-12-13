import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { LOGIN_ACCOUNT_FREE_FAILURES, LOGIN_FREE_FAILURES } from '../src/auth/login-backoff';
import { configureApp } from '../src/common/configure-app';
import { hashIp } from '../src/common/client-ip';
import { createUser, disconnectTestPrisma, getTestPrisma, resetDb } from './factories';

const PASSWORD = 'senha-forte-123';
const WRONG = 'senha-errada-999';
let seq = 0;
/** Um IP novo a cada chamada: o throttle HTTP por IP nunca interfere no que se testa aqui. */
const freshIp = (): string => `10.${200 + ((seq >> 16) & 15)}.${(seq >> 8) & 255}.${++seq & 255}`;
const past = (): Date => new Date(Date.now() - 1000);

describe('atraso progressivo de login por conta e IP (e2e, ADR 0021)', () => {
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

  const login = (email: string, password: string, ip: string = freshIp()) =>
    request(http).post('/auth/login').set('X-Forwarded-For', ip).send({ email, password });
  const account = (email: string) =>
    getTestPrisma().user.findUniqueOrThrow({ where: { email }, select: { id: true, loginFailures: true, loginLockedUntil: true } });
  const ipRow = async (email: string, ip: string) => {
    const { id } = await account(email);
    return getTestPrisma().loginThrottle.findUnique({ where: { userId_ipHash: { userId: id, ipHash: hashIp(ip) } } });
  };
  const expireIp = async (email: string, ip: string) => {
    const { id } = await account(email);
    await getTestPrisma().loginThrottle.update({
      where: { userId_ipHash: { userId: id, ipHash: hashIp(ip) } },
      data: { lockedUntil: past() },
    });
  };
  const wrongTimes = async (email: string, ip: string, n: number) => {
    for (let i = 0; i < n; i++) await login(email, WRONG, ip).expect(401);
  };

  it('antes do limiar, a senha certa continua entrando e zera os contadores', async () => {
    const u = await createUser({ password: PASSWORD });
    const ip = freshIp();
    await wrongTimes(u.email, ip, LOGIN_FREE_FAILURES - 1);
    expect((await account(u.email)).loginFailures).toBe(LOGIN_FREE_FAILURES - 1);
    expect((await ipRow(u.email, ip))?.lockedUntil).toBeNull();
    await login(u.email, PASSWORD, ip).expect(200);
    expect(await account(u.email)).toMatchObject({ loginFailures: 0, loginLockedUntil: null });
    expect(await ipRow(u.email, ip)).toBeNull();
  });

  it('cada falha renova a última atividade da linha (base da faxina periódica)', async () => {
    const u = await createUser({ password: PASSWORD });
    const ip = freshIp();
    await wrongTimes(u.email, ip, 1);
    const { id } = await account(u.email);
    const old = new Date(Date.now() - 30 * 3_600_000);
    await getTestPrisma().loginThrottle.update({ where: { userId_ipHash: { userId: id, ipHash: hashIp(ip) } }, data: { updatedAt: old } });
    await wrongTimes(u.email, ip, 1);
    expect((await ipRow(u.email, ip))!.updatedAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
  });

  it('após 5 erros do mesmo IP, a senha certa dá 401 nesse IP durante o atraso; depois entra e zera', async () => {
    const u = await createUser({ password: PASSWORD });
    const ip = freshIp();
    await wrongTimes(u.email, ip, LOGIN_FREE_FAILURES);
    const row = await ipRow(u.email, ip);
    expect(row?.failures).toBe(LOGIN_FREE_FAILURES);
    expect(row!.lockedUntil!.getTime()).toBeGreaterThan(Date.now());

    await login(u.email, PASSWORD, ip).expect(401);
    // Tentativa durante o atraso não conta (não prolonga o atraso).
    expect((await ipRow(u.email, ip))?.failures).toBe(LOGIN_FREE_FAILURES);
    expect((await account(u.email)).loginFailures).toBe(LOGIN_FREE_FAILURES);

    await expireIp(u.email, ip);
    const ok = await login(u.email, PASSWORD, ip).expect(200);
    expect(ok.headers['set-cookie']).toBeDefined();
    expect(await ipRow(u.email, ip)).toBeNull();
    expect((await account(u.email)).loginFailures).toBe(0);
  });

  it('falha logo após o atraso dobra o próximo atraso (1, 2 min...)', async () => {
    const u = await createUser({ password: PASSWORD });
    const ip = freshIp();
    await wrongTimes(u.email, ip, LOGIN_FREE_FAILURES);
    const first = (await ipRow(u.email, ip))!.lockedUntil!.getTime() - Date.now();
    expect(first).toBeGreaterThan(30_000);
    expect(first).toBeLessThanOrEqual(60_000);

    await expireIp(u.email, ip);
    await login(u.email, WRONG, ip).expect(401);
    const second = (await ipRow(u.email, ip))!.lockedUntil!.getTime() - Date.now();
    expect(second).toBeGreaterThan(90_000);
    expect(second).toBeLessThanOrEqual(120_000);
  });

  it('rajada paralela: só o limiar de tentativas é reservado (e verificado); o resto cai no atraso', async () => {
    const u = await createUser({ password: PASSWORD });
    const ip = freshIp();
    const burst = await Promise.all(Array.from({ length: 9 }, () => login(u.email, WRONG, ip)));
    expect(burst.map((r) => r.status)).toEqual(Array(9).fill(401));
    // Só as reservadas (as que chegam ao argon2 real) incrementam os contadores.
    expect((await ipRow(u.email, ip))?.failures).toBe(LOGIN_FREE_FAILURES);
    expect((await account(u.email)).loginFailures).toBe(LOGIN_FREE_FAILURES);
    // E a senha certa (10ª do limite HTTP) não passa depois do limiar.
    await login(u.email, PASSWORD, ip).expect(401);
  });

  it('o IP atacante em atraso não tranca a vítima, que entra de outro IP (e o atraso do atacante continua)', async () => {
    const u = await createUser({ password: PASSWORD });
    const attacker = freshIp();
    await wrongTimes(u.email, attacker, LOGIN_FREE_FAILURES);
    await login(u.email, PASSWORD, attacker).expect(401);

    const victim = freshIp();
    await login(u.email, PASSWORD, victim).expect(200);
    expect((await account(u.email)).loginFailures).toBe(0);
    // O sucesso da vítima não destrava o atacante.
    expect((await ipRow(u.email, attacker))?.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    await login(u.email, PASSWORD, attacker).expect(401);
  });

  it('teto global: falhas acumuladas de muitos IPs travam a conta para todos os IPs', async () => {
    const u = await createUser({ password: PASSWORD });
    const perIp = LOGIN_FREE_FAILURES - 1;
    // 49 falhas espalhadas em IPs diferentes (cada IP fica abaixo do próprio limiar).
    const ips = Array.from({ length: Math.ceil((LOGIN_ACCOUNT_FREE_FAILURES - 1) / perIp) }, freshIp);
    let sent = 0;
    for (const ip of ips) {
      for (let i = 0; i < perIp && sent < LOGIN_ACCOUNT_FREE_FAILURES - 1; i++, sent++) {
        await login(u.email, WRONG, ip).expect(401);
      }
    }
    expect((await account(u.email)).loginFailures).toBe(LOGIN_ACCOUNT_FREE_FAILURES - 1);
    expect((await account(u.email)).loginLockedUntil).toBeNull();

    await login(u.email, WRONG, freshIp()).expect(401); // a 50ª
    expect((await account(u.email)).loginLockedUntil!.getTime()).toBeGreaterThan(Date.now());
    // Nem um IP novo, nem um já conhecido entra com a senha certa.
    await login(u.email, PASSWORD, freshIp()).expect(401);
    await login(u.email, PASSWORD, ips[0]).expect(401);

    await getTestPrisma().user.update({ where: { email: u.email }, data: { loginLockedUntil: past() } });
    await login(u.email, PASSWORD, freshIp()).expect(200);
    expect((await account(u.email)).loginFailures).toBe(0);
  }, 60_000);

  it('recuperação por código zera o atraso da conta e de todos os IPs', async () => {
    const reg = await request(http)
      .post('/auth/register')
      .set('X-Forwarded-For', freshIp())
      .send({ name: 'Aluna Teste', email: 'aluna-recover@example.test', password: PASSWORD });
    expect(reg.status).toBe(201);
    const { recoveryCode } = reg.body as { recoveryCode: string };
    const email = 'aluna-recover@example.test';
    const a = freshIp();
    const b = freshIp();
    await wrongTimes(email, a, LOGIN_FREE_FAILURES);
    await wrongTimes(email, b, 2);
    await login(email, PASSWORD, a).expect(401);

    await request(http)
      .post('/auth/password/recover')
      .set('X-Forwarded-For', freshIp())
      .send({ email, recoveryCode, newPassword: 'nova-senha-456' })
      .expect(200);
    expect(await account(email)).toMatchObject({ loginFailures: 0, loginLockedUntil: null });
    const { id } = await account(email);
    expect(await getTestPrisma().loginThrottle.count({ where: { userId: id } })).toBe(0);
    await login(email, 'nova-senha-456', a).expect(200);
  });

  it('mesma resposta para conta inexistente, senha errada e conta em atraso', async () => {
    const u = await createUser({ password: PASSWORD });
    const ip = freshIp();
    const missing = await login('nao-existe@example.com', WRONG).expect(401);
    const wrong = await login(u.email, WRONG).expect(401);
    await wrongTimes(u.email, ip, LOGIN_FREE_FAILURES);
    const lockedRight = await login(u.email, PASSWORD, ip).expect(401);
    const lockedWrong = await login(u.email, WRONG, ip).expect(401);
    for (const r of [wrong, lockedRight, lockedWrong]) {
      expect(r.body).toEqual(missing.body);
      expect(r.headers['set-cookie']).toBeUndefined();
    }
    expect((missing.body as { error: { code: string } }).error.code).toBe('INVALID_CREDENTIALS');
  });

  it('conta inexistente não cria estado; o IP gravado é só o hash (nunca o IP cru)', async () => {
    await login('fantasma@example.com', WRONG).expect(401);
    expect(await getTestPrisma().loginThrottle.count()).toBe(0);

    const u = await createUser({ password: PASSWORD });
    const ip = '10.77.88.99';
    await login(u.email, WRONG, ip).expect(401);
    const { id } = await account(u.email);
    const rows = await getTestPrisma().loginThrottle.findMany({ where: { userId: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.ipHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(ip);
  });
});
