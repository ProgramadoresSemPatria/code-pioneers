import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { IntegrityService } from '../src/integrity/integrity.service';
import {
  createCompletedAssessment,
  createEnrollment,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
  type TestEnrollment,
} from './factories';

const at = '2026-12-10T12:00:00.000Z';
const paste = (length: number, extra: object = {}) => ({ type: 'paste', payload: { length }, occurredAt: at, ...extra });

describe('integrity-events (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  let enrollment: TestEnrollment;
  let cookie: string;

  const cookieFor = async (userId: string): Promise<string> => {
    const token = await app
      .get(JwtService)
      .signAsync({ sub: userId, role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
    return `cp_session=${token}`;
  };
  const send = (events: unknown[], c: string | undefined = cookie) => {
    const r = request(http).post('/integrity-events');
    if (c) r.set('Cookie', c);
    return r.send({ events });
  };
  const stored = () => getTestPrisma().integrityEvent.findMany({ orderBy: { createdAt: 'asc' } });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetDb();
    enrollment = await createEnrollment();
    cookie = await cookieFor(enrollment.userId);
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  it('paste de 400 caracteres grava HIGH mesmo com severity LOW do cliente', async () => {
    const res = await send([paste(400, { severity: 'LOW' })]).expect(202);
    expect(res.body).toEqual({ accepted: 1 });
    const rows = await stored();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ severity: 'HIGH', type: 'paste', enrollmentId: enrollment.id, assessmentId: null });
  });

  it('tab_blur e fast_typing gravam a severidade calculada', async () => {
    await send([
      { type: 'tab_blur', payload: { durationMs: 30_000 }, occurredAt: at },
      { type: 'fast_typing', payload: { chars: 500, ms: 1000 }, occurredAt: at },
    ]).expect(202);
    expect((await stored()).map((r) => [r.type, r.severity]).sort()).toEqual([
      ['fast_typing', 'MED'],
      ['tab_blur', 'MED'],
    ]);
  });

  it('assessmentId do próprio aluno é aceito e ligado à avaliação', async () => {
    const a = await createCompletedAssessment(enrollment.id, 'EXAM', 10);
    await send([paste(10, { assessmentId: a.id })]).expect(202);
    expect((await stored())[0]).toMatchObject({ assessmentId: a.id, severity: 'LOW' });
  });

  it('51 eventos → 422; lote vazio → 422', async () => {
    await send(Array.from({ length: 51 }, () => paste(10))).expect(422);
    await send([]).expect(422);
    expect(await stored()).toHaveLength(0);
  });

  it.each(['inconsistency', 'similarity', 'outro'])('tipo %s vindo do cliente → 422', async (type) => {
    await send([{ type, payload: {}, occurredAt: at }]).expect(422);
    expect(await stored()).toHaveLength(0);
  });

  it('payload sem o campo do tipo → 422', async () => {
    await send([{ type: 'paste', payload: {}, occurredAt: at }]).expect(422);
  });

  it('1 evento inválido entre válidos → 422 e nada gravado', async () => {
    await send([paste(10), { type: 'paste', payload: { length: 5 }, occurredAt: 'ontem' }, paste(20)]).expect(422);
    expect(await stored()).toHaveLength(0);
  });

  it('assessmentId de outro aluno ou inexistente → 404, sem gravar', async () => {
    const other = await createEnrollment();
    const a = await createCompletedAssessment(other.id, 'EXAM', 10);
    await send([paste(10), paste(10, { assessmentId: a.id })]).expect(404);
    await send([paste(10, { assessmentId: '00000000-0000-4000-8000-000000000000' })]).expect(404);
    expect(await stored()).toHaveLength(0);
  });

  it.each(['APPROVED', 'CERTIFIED', 'FAILED', 'REVOKED'] as const)(
    'assessmentId de matrícula %s → 404, sem gravar nada',
    async (status) => {
      const closed = await createEnrollment({ status });
      const a = await createCompletedAssessment(closed.id, 'EXAM', 10);
      await send([paste(10, { assessmentId: a.id })], await cookieFor(closed.userId)).expect(404);
      await send([paste(10), paste(10, { assessmentId: a.id })], await cookieFor(closed.userId)).expect(404);
      expect(await stored()).toHaveLength(0);
    },
  );

  it('sem matrícula ativa e sem assessmentId → 404', async () => {
    const closed = await createEnrollment({ status: 'CERTIFIED' });
    await send([paste(10)], await cookieFor(closed.userId)).expect(404);
    expect(await stored()).toHaveLength(0);
  });

  it.each([{ events: 'x' }, { events: [null] }, { events: [[]] }, { events: [42] }, {}])(
    'corpo malformado %j → 422, nunca 500',
    async (body) => {
      await request(http).post('/integrity-events').set('Cookie', cookie).send(body).expect(422);
      expect(await stored()).toHaveLength(0);
    },
  );

  it('sem autenticação → 401', async () => {
    await send([paste(10)], '').expect(401);
  });

  describe('integrityLevelFor', () => {
    const level = (id: string) => app.get(IntegrityService).integrityLevelFor(id);
    const add = (severities: ('LOW' | 'MED' | 'HIGH')[]) =>
      getTestPrisma().integrityEvent.createMany({
        data: severities.map((severity) => ({ enrollmentId: enrollment.id, type: 'paste', severity, payload: {} })),
      });

    it('[MED, LOW] → medium', async () => {
      await add(['MED', 'LOW']);
      expect(await level(enrollment.id)).toBe('medium');
    });

    it('sem eventos → high', async () => {
      expect(await level(enrollment.id)).toBe('high');
    });

    it('muitos sinais → low', async () => {
      await add(['HIGH', 'HIGH', 'HIGH']);
      expect(await level(enrollment.id)).toBe('low');
    });
  });
});
