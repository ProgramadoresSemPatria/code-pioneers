import { createHmac } from 'node:crypto';
import type { Server } from 'node:http';
import { Logger, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiErrorSchema, recoverResponseSchema, registerResponseSchema } from '@cp/shared/dto/auth';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { createUser, disconnectTestPrisma, getTestPrisma, resetDb } from './factories';

const PASSWORD = 'senha-forte-123';
let seq = 0;
/** IP próprio por teste (o app confia em 1 proxy): o throttle não vaza entre testes. */
const nextIp = (): string => `10.${(seq >> 16) & 255}.${(seq >> 8) & 255}.${++seq & 255}`;

describe('auth (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  let ip: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetDb();
    ip = nextIp();
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  const post = (path: string, body: unknown, cookie?: string) => {
    const r = request(http).post(path).set('X-Forwarded-For', ip);
    if (cookie) r.set('Cookie', cookie);
    return r.send(body as object);
  };
  const get = (path: string, cookie?: string) => {
    const r = request(http).get(path).set('X-Forwarded-For', ip);
    if (cookie) r.set('Cookie', cookie);
    return r;
  };
  type Body = { id: string; email: string; recoveryCode: string; error: { code: string; message: string } };
  const body = (res: request.Response): Body => res.body as Body;
  const expectError = (res: request.Response, code: string): void => {
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
    expect(body(res).error.code).toBe(code);
  };
  const setCookies = (res: request.Response): string[] => [res.headers['set-cookie'] as unknown as string[] | string]
    .flat()
    .filter((c): c is string => typeof c === 'string');
  const sessionCookie = (res: request.Response): string => {
    const raw = setCookies(res).find((c) => c.startsWith('cp_session='));
    if (!raw) throw new Error('sem cookie cp_session');
    return raw.split(';')[0]!;
  };

  const register = async (email = `ana-${Math.random().toString(36).slice(2)}@example.com`) => {
    const res = await post('/auth/register', { name: 'Ana Silva', email, password: PASSWORD }).expect(201);
    return { email, res, cookie: sessionCookie(res), recoveryCode: body(res).recoveryCode };
  };
  const recover = (email: string, recoveryCode: string, newPassword = 'outra-senha-456') =>
    post('/auth/password/recover', { email, recoveryCode, newPassword });

  describe('register', () => {
    it('201 com UserDto + recoveryCode, cookie HttpOnly/SameSite=Lax, sem passwordHash', async () => {
      const { res } = await register();
      expect(registerResponseSchema.safeParse(res.body).success).toBe(true);
      expect(res.body).not.toHaveProperty('passwordHash');
      const cookie = setCookies(res).find((c) => c.startsWith('cp_session='))!;
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(cookie).toMatch(/Path=\//);
      expect(cookie).not.toMatch(/Secure/i);
      expect(cookie).toMatch(/Max-Age=604800|Expires=/);
    });

    it('responde com Cache-Control: no-store (sucesso e erro)', async () => {
      const { res } = await register();
      expect(res.headers['cache-control']).toBe('no-store');
      const err = await post('/auth/login', { email: 'x@example.com', password: 'qualquer-senha' }).expect(401);
      expect(err.headers['cache-control']).toBe('no-store');
    });

    it('guarda só o argon2id do senha e do código (nunca em claro)', async () => {
      const { email, recoveryCode } = await register();
      const u = await getTestPrisma().user.findUniqueOrThrow({ where: { email } });
      expect(u.passwordHash).toMatch(/^\$argon2id\$/);
      expect(u.recoveryCodeHash).toMatch(/^\$argon2id\$/);
      expect(JSON.stringify(u)).not.toContain(recoveryCode);
      expect(JSON.stringify(u)).not.toContain(PASSWORD);
    });

    it('e-mail duplicado → 409 EMAIL_TAKEN', async () => {
      const { email } = await register();
      const res = await post('/auth/register', { name: 'Outra', email: email.toUpperCase(), password: PASSWORD }).expect(409);
      expectError(res, 'EMAIL_TAKEN');
    });

    it('entrada inválida → 400 VALIDATION_ERROR citando campos, nunca valores', async () => {
      const res = await post('/auth/register', { name: 'A', email: 'x@example.com', password: 'curta-demais' }).expect(400);
      expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
      expect(body(res).error.code).toBe('VALIDATION_ERROR');
      expect(body(res).error.message).toContain('name');
      expect(JSON.stringify(res.body)).not.toContain('curta-demais');
      await post('/auth/register', { name: 'Ana', email: 'a@example.com', password: PASSWORD, role: 'ADMIN' }).expect(400);
      await post('/auth/register', undefined).expect(400);
    });
  });

  describe('login', () => {
    it('200 com UserDto + cookie', async () => {
      const user = await createUser({ password: PASSWORD });
      const res = await post('/auth/login', { email: user.email, password: PASSWORD }).expect(200);
      expect(res.body).toEqual({ id: user.id, name: user.name, email: user.email, role: 'STUDENT' });
      expect(sessionCookie(res)).toMatch(/^cp_session=.+/);
    });

    it('senha errada e e-mail inexistente → 401 com a mesma resposta', async () => {
      const user = await createUser({ password: PASSWORD });
      const a = await post('/auth/login', { email: user.email, password: 'errada-errada' }).expect(401);
      const b = await post('/auth/login', { email: 'nao-existe@example.com', password: 'errada-errada' }).expect(401);
      expect(a.body).toEqual(b.body);
      expect(body(a).error.code).toBe('INVALID_CREDENTIALS');
      expect(setCookies(a)).toEqual([]);
    });

    it('corpo que não é JSON (form-urlencoded, text/plain) → 415 e sem cookie', async () => {
      const user = await createUser({ password: PASSWORD });
      const form = await request(http)
        .post('/auth/login')
        .set('X-Forwarded-For', ip)
        .type('form')
        .send({ email: user.email, password: PASSWORD });
      expect(form.status).toBe(415);
      expectError(form, 'UNSUPPORTED_MEDIA_TYPE');
      expect(setCookies(form)).toEqual([]);
      const text = await request(http).post('/auth/login').set('X-Forwarded-For', ip).type('text/plain').send('oi');
      expect(text.status).toBe(415);
    });

    it('o 11º login em 1 minuto → 429 no formato de erro', async () => {
      for (let i = 0; i < 10; i++) {
        await post('/auth/login', { email: 'x@example.com', password: 'qualquer-senha' }).expect(401);
      }
      const res = await post('/auth/login', { email: 'x@example.com', password: 'qualquer-senha' }).expect(429);
      expectError(res, 'TOO_MANY_REQUESTS');
      // outro IP não é afetado
      ip = nextIp();
      await post('/auth/login', { email: 'x@example.com', password: 'qualquer-senha' }).expect(401);
    });
  });

  describe('me e logout', () => {
    it('sem cookie → 401 UNAUTHORIZED', async () => {
      const res = await get('/auth/me').expect(401);
      expectError(res, 'UNAUTHORIZED');
    });

    it('com cookie → UserDto vindo do banco', async () => {
      const { cookie, res } = await register();
      const me = await get('/auth/me', cookie).expect(200);
      expect(me.body).toEqual({ id: body(res).id, name: 'Ana Silva', email: body(res).email, role: 'STUDENT' });
    });

    it('cookie adulterado → 401', async () => {
      const { cookie } = await register();
      await get('/auth/me', `${cookie}x`).expect(401);
      await get('/auth/me', 'cp_session=lixo').expect(401);
    });

    it('token com outro algoritmo (HS512, none) → 401', async () => {
      const { res } = await register();
      const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const payload = b64({ sub: body(res).id, role: 'ADMIN', sv: 0, exp: Math.floor(Date.now() / 1000) + 600 });
      const secret = process.env.JWT_SECRET!;
      const h512 = b64({ alg: 'HS512', typ: 'JWT' });
      const sig512 = createHmac('sha512', secret).update(`${h512}.${payload}`).digest('base64url');
      await get('/auth/me', `cp_session=${h512}.${payload}.${sig512}`).expect(401);
      await get('/auth/me', `cp_session=${b64({ alg: 'none', typ: 'JWT' })}.${payload}.`).expect(401);
    });

    it('usuário apagado → 401', async () => {
      const { cookie, res } = await register();
      await getTestPrisma().user.delete({ where: { id: body(res).id } });
      await get('/auth/me', cookie).expect(401);
    });

    it('sessionVersion diferente → 401', async () => {
      const { cookie, res } = await register();
      await getTestPrisma().user.update({ where: { id: body(res).id }, data: { sessionVersion: { increment: 1 } } });
      await get('/auth/me', cookie).expect(401);
    });

    it('logout → 204 e limpa o cookie com as mesmas opções', async () => {
      const res = await post('/auth/logout', undefined).expect(204);
      expect(res.headers['cache-control']).toBe('no-store');
      const c = setCookies(res).find((x) => x.startsWith('cp_session='))!;
      expect(c).toMatch(/cp_session=;/);
      expect(c).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect(c).toMatch(/HttpOnly/i);
      expect(c).toMatch(/SameSite=Lax/i);
      expect(c).toMatch(/Path=\//);
    });
  });

  describe('recuperação de senha', () => {
    it('200 com código NOVO; o antigo deixa de valer; a senha nova funciona e a antiga não', async () => {
      const { email, recoveryCode } = await register();
      const res = await recover(email, recoveryCode).expect(200);
      expect(recoverResponseSchema.safeParse(res.body).success).toBe(true);
      expect(body(res).recoveryCode).not.toBe(recoveryCode);

      const again = await recover(email, recoveryCode, 'terceira-senha-789').expect(422);
      expect(body(again).error.code).toBe('INVALID_RECOVERY');

      await post('/auth/login', { email, password: 'outra-senha-456' }).expect(200);
      await post('/auth/login', { email, password: PASSWORD }).expect(401);
      // o código novo também funciona (e gira de novo)
      await recover(email, body(res).recoveryCode, 'terceira-senha-789').expect(200);
    });

    it('aceita o código digitado em minúsculas, sem hífens e com o/i/l no lugar de 0/1', async () => {
      const { email, recoveryCode } = await register();
      const typed = recoveryCode.replace(/-/g, ' ').toLowerCase().replace(/0/g, 'o').replace(/1/g, 'l');
      await recover(email, typed).expect(200);
    });

    it('sessões antigas caem (cookie anterior → 401) e a conta continua acessível por login novo', async () => {
      const { email, recoveryCode, cookie } = await register();
      await get('/auth/me', cookie).expect(200);
      await recover(email, recoveryCode).expect(200);
      await get('/auth/me', cookie).expect(401);
      const login = await post('/auth/login', { email, password: 'outra-senha-456' }).expect(200);
      await get('/auth/me', sessionCookie(login)).expect(200);
    });

    it('e-mail inexistente, sem código, código errado → 422 com a mesma resposta', async () => {
      const { email } = await register();
      const noCode = await createUser({ password: PASSWORD });
      const wrong = 'ABCD-EFGH-JKMN';
      const a = await recover(email, wrong).expect(422);
      const b = await recover('nao-existe@example.com', wrong).expect(422);
      const c = await recover(noCode.email, wrong).expect(422);
      expect(b.body).toEqual(a.body);
      expect(c.body).toEqual(a.body);
      expect(body(a).error.code).toBe('INVALID_RECOVERY');
    });

    it('formato inválido → 400 sem eco do valor', async () => {
      const res = await recover('a@example.com', 'curto').expect(400);
      expect(body(res).error.code).toBe('VALIDATION_ERROR');
      expect(body(res).error.message).toContain('recoveryCode');
      expect(JSON.stringify(res.body)).not.toContain('outra-senha-456');
    });

    it('5 erros seguidos bloqueiam 15 min: a 6ª tentativa com o código certo → 422', async () => {
      const { email, recoveryCode } = await register();
      for (let i = 0; i < 5; i++) {
        // cada tentativa de um IP diferente, para o bloqueio vir do banco e não do throttle
        ip = nextIp();
        await recover(email, 'ABCD-EFGH-JKMN').expect(422);
      }
      ip = nextIp();
      await recover(email, recoveryCode).expect(422);
      const u = await getTestPrisma().user.findUniqueOrThrow({ where: { email } });
      expect(u.recoveryLockedUntil!.getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);
      expect(u.recoveryLockedUntil!.getTime()).toBeLessThan(Date.now() + 16 * 60_000);
    });

    it('depois que o bloqueio expira, o código certo volta a funcionar', async () => {
      const { email, recoveryCode } = await register();
      for (let i = 0; i < 5; i++) {
        ip = nextIp();
        await recover(email, 'ABCD-EFGH-JKMN').expect(422);
      }
      await getTestPrisma().user.update({ where: { email }, data: { recoveryLockedUntil: new Date(Date.now() - 1000) } });
      ip = nextIp();
      await recover(email, recoveryCode).expect(200);
      const u = await getTestPrisma().user.findUniqueOrThrow({ where: { email } });
      expect(u.recoveryAttempts).toBe(0);
      expect(u.recoveryLockedUntil).toBeNull();
    });

    it('4 erros e depois o código certo → 200 e zera o contador', async () => {
      const { email, recoveryCode } = await register();
      for (let i = 0; i < 4; i++) {
        ip = nextIp();
        await recover(email, 'ABCD-EFGH-JKMN').expect(422);
      }
      ip = nextIp();
      await recover(email, recoveryCode).expect(200);
      const u = await getTestPrisma().user.findUniqueOrThrow({ where: { email } });
      expect(u.recoveryAttempts).toBe(0);
    });

    it('duas requisições simultâneas com o mesmo código → exatamente uma 200', async () => {
      const { email, recoveryCode } = await register();
      const ips = [nextIp(), nextIp()];
      const results = await Promise.all(
        ips.map((addr) =>
          request(http)
            .post('/auth/password/recover')
            .set('X-Forwarded-For', addr)
            .send({ email, recoveryCode, newPassword: 'outra-senha-456' }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
    });

    it('throttle próprio: a 6ª chamada em 1 minuto → 429', async () => {
      for (let i = 0; i < 5; i++) await recover('nao-existe@example.com', 'ABCD-EFGH-JKMN').expect(422);
      const res = await recover('nao-existe@example.com', 'ABCD-EFGH-JKMN').expect(429);
      expect(body(res).error.code).toBe('TOO_MANY_REQUESTS');
    });
  });

  describe('POST /auth/recovery-code (logado)', () => {
    it('200 com código novo; o antigo para de valer; a sessão continua válida', async () => {
      const { email, recoveryCode, cookie } = await register();
      const res = await post('/auth/recovery-code', { password: PASSWORD }, cookie).expect(200);
      expect(recoverResponseSchema.safeParse(res.body).success).toBe(true);
      expect(body(res).recoveryCode).not.toBe(recoveryCode);
      await get('/auth/me', cookie).expect(200);
      await recover(email, recoveryCode).expect(422);
      ip = nextIp();
      await recover(email, body(res).recoveryCode).expect(200);
    });

    it('senha errada → 401 INVALID_CREDENTIALS; sem sessão → 401', async () => {
      const { cookie } = await register();
      const res = await post('/auth/recovery-code', { password: 'senha-errada-1' }, cookie).expect(401);
      expect(body(res).error.code).toBe('INVALID_CREDENTIALS');
      await post('/auth/recovery-code', { password: PASSWORD }).expect(401);
    });
  });

  describe('POST /admin/users/recovery-code', () => {
    const asAdmin = async () => {
      const admin = await createUser({ role: 'ADMIN', password: PASSWORD });
      const login = await post('/auth/login', { email: admin.email, password: PASSWORD }).expect(200);
      return { admin, cookie: sessionCookie(login) };
    };

    it('admin → 200 com código novo; o código funciona no recover; zera tentativas/bloqueio', async () => {
      const { email, recoveryCode } = await register();
      await getTestPrisma().user.update({
        where: { email },
        data: { recoveryAttempts: 3, recoveryLockedUntil: new Date(Date.now() + 600_000) },
      });
      const { cookie } = await asAdmin();
      const res = await post('/admin/users/recovery-code', { email }, cookie).expect(200);
      expect(recoverResponseSchema.safeParse(res.body).success).toBe(true);
      const u = await getTestPrisma().user.findUniqueOrThrow({ where: { email } });
      expect(u.recoveryAttempts).toBe(0);
      expect(u.recoveryLockedUntil).toBeNull();
      ip = nextIp();
      await recover(email, recoveryCode).expect(422);
      ip = nextIp();
      await recover(email, body(res).recoveryCode).expect(200);
    });

    it('não incrementa sessionVersion e registra auditoria sem o código', async () => {
      const { email, cookie: studentCookie } = await register();
      const { admin, cookie } = await asAdmin();
      const spy = vi.spyOn(Logger.prototype, 'log');
      const res = await post('/admin/users/recovery-code', { email }, cookie).expect(200);
      const logged = spy.mock.calls.map((c) => String(c[0])).join('\n');
      spy.mockRestore();
      const u = await getTestPrisma().user.findUniqueOrThrow({ where: { email } });
      expect(logged).toContain(admin.id);
      expect(logged).toContain(u.id);
      expect(logged).not.toContain(body(res).recoveryCode);
      await get('/auth/me', studentCookie).expect(200);
    });

    it('Cache-Control: no-store', async () => {
      const { cookie } = await asAdmin();
      const { email } = await register();
      const res = await post('/admin/users/recovery-code', { email }, cookie).expect(200);
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('aluno → 403; sem sessão → 401', async () => {
      const { cookie, email } = await register();
      const forbidden = await post('/admin/users/recovery-code', { email }, cookie).expect(403);
      expect(body(forbidden).error.code).toBe('FORBIDDEN');
      await post('/admin/users/recovery-code', { email }).expect(401);
    });

    it('alvo inexistente ou admin → 404 NOT_FOUND', async () => {
      const { cookie, admin } = await asAdmin();
      const other = await createUser({ role: 'ADMIN' });
      const a = await post('/admin/users/recovery-code', { email: 'nao-existe@example.com' }, cookie).expect(404);
      const b = await post('/admin/users/recovery-code', { email: other.email }, cookie).expect(404);
      await post('/admin/users/recovery-code', { email: admin.email }, cookie).expect(404);
      expect(a.body).toEqual(b.body);
      expect(body(a).error.code).toBe('NOT_FOUND');
    });

    it('e-mail inválido → 400', async () => {
      const { cookie } = await asAdmin();
      await post('/admin/users/recovery-code', { email: 'nao-e-email' }, cookie).expect(400);
    });
  });
});
