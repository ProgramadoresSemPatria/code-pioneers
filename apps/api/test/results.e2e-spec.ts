import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { resultViewSchema } from '@cp/shared/dto/result';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { apiErrorSchema } from '@cp/shared/dto/auth';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import {
  completeAllLessons,
  createCompletedAssessment,
  createEnrollment,
  createPracticalWithReview,
  createTrailWithModules,
  createUser,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

const PASSWORD = 'senha-forte-123';
// Diferente do recálculo de propósito: a resposta deve vir do certificado assinado.
const CERT_BREAKDOWN = { exam: 16, practical: 24, interview: 25, tracking: 15 };
let seq = 0;
const nextIp = (): string => `10.22.${(seq >> 8) & 255}.${++seq & 255}`;

describe('GET /enrollments/me/result (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  const prisma = getTestPrisma();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetDb();
    await createTrailWithModules('full-stack-engineer'); // 4 aulas ativas
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  const get = (cookie?: string) => {
    const r = request(http).get('/enrollments/me/result').set('X-Forwarded-For', nextIp());
    return cookie ? r.set('Cookie', cookie) : r;
  };

  async function student(): Promise<{ id: string; cookie: string }> {
    const user = await createUser({ password: PASSWORD });
    const res = await request(http)
      .post('/auth/login')
      .set('X-Forwarded-For', nextIp())
      .send({ email: user.email, password: PASSWORD })
      .expect(200);
    const cookie = (res.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('cp_session='))!
      .split(';')[0]!;
    return { id: user.id, cookie };
  }

  const errorCode = (res: request.Response): string => {
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
    return (res.body as { error: { code: string } }).error.code;
  };

  /** Matrícula finalizada com as três avaliações; exam/practical/interview definem a nota. */
  async function finished(
    userId: string,
    status: 'FAILED' | 'APPROVED' | 'CERTIFIED',
    scores: { exam: number; interview: number },
    finishedAt = new Date(),
  ) {
    const enrollment = await createEnrollment({ userId, status });
    await prisma.enrollment.update({ where: { id: enrollment.id }, data: { finishedAt } });
    await createCompletedAssessment(enrollment.id, 'EXAM', scores.exam);
    await createPracticalWithReview(enrollment.id); // 24
    await createCompletedAssessment(enrollment.id, 'INTERVIEW', scores.interview);
    return enrollment;
  }

  async function certify(
    enrollmentId: string,
    status: 'VALID' | 'REVOKED',
    publicCode: string,
    level: 'APPROVED' | 'DISTINCTION' = 'DISTINCTION',
  ) {
    await prisma.signingKey.upsert({
      where: { keyId: 'results-key' },
      update: {},
      create: { keyId: 'results-key', publicKey: 'pk' },
    });
    await prisma.certificate.create({
      data: {
        enrollmentId,
        publicCode,
        finalScore: 80,
        level,
        scoreBreakdown: CERT_BREAKDOWN,
        integrityLevel: 'none',
        payloadHash: 'h',
        signature: 's',
        keyId: 'results-key',
        status,
      },
    });
  }

  it('sem sessão → 401', async () => {
    const res = await get().expect(401);
    expect(errorCode(res)).toBe('UNAUTHORIZED');
  });

  it('sem matrícula → 404 NO_RESULT', async () => {
    const { cookie } = await student();
    const res = await get(cookie).expect(404);
    expect(errorCode(res)).toBe('NO_RESULT');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('matrícula IN_PROGRESS ou ASSESSING → 404 NO_RESULT', async () => {
    const { id, cookie } = await student();
    const e = await createEnrollment({ userId: id, status: 'IN_PROGRESS' });
    expect(errorCode(await get(cookie).expect(404))).toBe('NO_RESULT');
    await prisma.enrollment.update({ where: { id: e.id }, data: { status: 'ASSESSING' } });
    expect(errorCode(await get(cookie).expect(404))).toBe('NO_RESULT');
  });

  it('FAILED antiga + nova IN_PROGRESS → 404 (não mostra a reprovação como atual)', async () => {
    const { id, cookie } = await student();
    await finished(id, 'FAILED', { exam: 5, interview: 10 });
    await createEnrollment({ userId: id, status: 'IN_PROGRESS' });
    expect(errorCode(await get(cookie).expect(404))).toBe('NO_RESULT');
  });

  it('só FAILED → failed com total e etapas reprovadas', async () => {
    const { id, cookie } = await student();
    const e = await finished(id, 'FAILED', { exam: 5, interview: 10 });
    await completeAllLessons(e.id, 4);
    const res = await get(cookie).expect(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = resultViewSchema.parse(res.body);
    expect(body).toMatchObject({
      enrollmentId: e.id,
      status: 'FAILED',
      result: 'failed',
      level: null,
      failedStages: ['exam', 'interview'],
      certificate: null,
    });
    expect(body.trail.slug).toBe('full-stack-engineer');
    expect(body.breakdown).toEqual({ exam: 5, practical: 24, interview: 10, tracking: 13.5 });
    expect(body.total).toBe(52.5);
  });

  it('APPROVED → passed, sem certificado', async () => {
    const { id, cookie } = await student();
    const e = await finished(id, 'APPROVED', { exam: 18, interview: 28 });
    await completeAllLessons(e.id, 4);
    const body = resultViewSchema.parse((await get(cookie).expect(200)).body);
    expect(body).toMatchObject({
      status: 'APPROVED',
      result: 'passed',
      level: 'approved',
      failedStages: [],
      certificate: null,
    });
    expect(body.total).toBe(83.5);
  });

  it('CERTIFIED com certificado VALID → code igual ao publicCode', async () => {
    const { id, cookie } = await student();
    const e = await finished(id, 'CERTIFIED', { exam: 18, interview: 30 });
    await completeAllLessons(e.id, 4);
    await certify(e.id, 'VALID', 'TLFS26-ABCD-EFGH-JKMN');
    const body = resultViewSchema.parse((await get(cookie).expect(200)).body);
    expect(body.status).toBe('CERTIFIED');
    expect(body.certificate).toEqual({ code: 'TLFS26-ABCD-EFGH-JKMN', status: 'VALID' });
    expect(body.level).toBe('distinction');
  });

  it('certificado REVOKED → certificate com status REVOKED e o código', async () => {
    const { id, cookie } = await student();
    const e = await finished(id, 'CERTIFIED', { exam: 18, interview: 30 });
    await completeAllLessons(e.id, 4);
    await certify(e.id, 'REVOKED', 'TLFS26-ABCD-EFGH-JKMN');
    const body = resultViewSchema.parse((await get(cookie).expect(200)).body);
    expect(body.status).toBe('CERTIFIED');
    expect(body.certificate).toEqual({ code: 'TLFS26-ABCD-EFGH-JKMN', status: 'REVOKED' });
    expect(body.total).toBe(80);
  });

  it('CERTIFIED usa nota, nível e breakdown gravados no certificado, não o recálculo', async () => {
    const { id, cookie } = await student();
    const e = await finished(id, 'CERTIFIED', { exam: 18, interview: 30 }); // recalculo: 85,5 distinction
    await completeAllLessons(e.id, 4);
    await certify(e.id, 'VALID', 'TLFS26-ABCD-EFGH-JKMN', 'APPROVED');
    const body = resultViewSchema.parse((await get(cookie).expect(200)).body);
    expect(body.total).toBe(80);
    expect(body.level).toBe('approved');
    expect(body.breakdown).toEqual(CERT_BREAKDOWN);
    expect(body.failedStages).toEqual([]);
  });

  it('duas FAILED → a mais recente', async () => {
    const { id, cookie } = await student();
    const older = await finished(
      id,
      'FAILED',
      { exam: 5, interview: 10 },
      new Date('2026-01-01T00:00:00Z'),
    );
    const newer = await finished(
      id,
      'FAILED',
      { exam: 8, interview: 12 },
      new Date('2026-06-01T00:00:00Z'),
    );
    const body = resultViewSchema.parse((await get(cookie).expect(200)).body);
    expect(body.enrollmentId).toBe(newer.id);
    expect(body.enrollmentId).not.toBe(older.id);
    expect(body.breakdown.exam).toBe(8);
  });

  it('aluno B não vê nada do aluno A → 404', async () => {
    const a = await student();
    const b = await student();
    await finished(a.id, 'FAILED', { exam: 5, interview: 10 });
    expect(errorCode(await get(b.cookie).expect(404))).toBe('NO_RESULT');
  });

  it('não vaza release, token nem código de liberação', async () => {
    const { id, cookie } = await student();
    const e = await finished(id, 'APPROVED', { exam: 18, interview: 30 });
    await prisma.certificateRelease.create({
      data: {
        enrollmentId: e.id,
        tokenHash: 'tokenhash-secreto',
        codeHash: 'codehash-secreto',
        expiresAt: new Date(Date.now() + 3600_000),
      },
    });
    const res = await get(cookie).expect(200);
    const keys = Object.keys(res.body as object);
    expect(keys).not.toContain('release');
    const raw = JSON.stringify(res.body);
    expect(raw).not.toMatch(/token|codeHash|secreto|release/i);
  });
});
