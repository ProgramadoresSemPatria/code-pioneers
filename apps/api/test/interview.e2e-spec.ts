import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { assessmentAcceptedSchema } from '@cp/shared/dto/assessment';
import { apiErrorSchema } from '@cp/shared/dto/auth';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import { AI_QUEUE, AiQueueService } from '../src/common/queues.module';
import {
  createCompletedAssessment,
  createEnrollment,
  createPracticalWithReview,
  createUser,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

let seq = 0;
const nextIp = (): string => `10.14.${(seq >> 8) & 255}.${++seq & 255}`;

describe('POST /assessments/interview/start (e2e)', () => {
  let app: INestApplication;
  let http: Server;
  const prisma = getTestPrisma();
  const enqueue = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AI_QUEUE)
      .useValue({ close: () => Promise.resolve() })
      .overrideProvider(AiQueueService)
      .useValue({ enqueue })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    http = app.getHttpServer() as Server;
  });

  beforeEach(async () => {
    await resetDb();
    enqueue.mockReset();
    enqueue.mockResolvedValue({ id: 'job-interview-1' });
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  const cookieFor = async (userId: string): Promise<string> => {
    const token = await app
      .get(JwtService)
      .signAsync({ sub: userId, role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
    return `cp_session=${token}`;
  };

  const post = (path: string, cookie?: string) => {
    const r = request(http).post(path).set('X-Forwarded-For', nextIp());
    return cookie ? r.set('Cookie', cookie) : r;
  };

  const errorCode = (res: request.Response): string => {
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
    return (res.body as { error: { code: string } }).error.code;
  };

  it('sem sessão → 401', async () => {
    const res = await post('/assessments/interview/start').expect(401);
    expect(errorCode(res)).toBe('UNAUTHORIZED');
  });

  it('sem matrícula ativa → 404', async () => {
    const user = await createUser();
    const cookie = await cookieFor(user.id);
    const res = await post('/assessments/interview/start', cookie).expect(404);
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
  });

  it('sem desafio prático ou prático não COMPLETED → 409 PRACTICAL_PENDING', async () => {
    const enrollment = await createEnrollment({ status: 'ASSESSING' });
    const cookie = await cookieFor(enrollment.userId);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);

    // Sem prático
    const missing = await post('/assessments/interview/start', cookie).expect(409);
    expect(errorCode(missing)).toBe('PRACTICAL_PENDING');
    expect(enqueue).not.toHaveBeenCalled();

    // Prático ainda em AWAITING_AI
    await prisma.assessment.create({
      data: {
        enrollmentId: enrollment.id,
        type: 'PRACTICAL',
        status: 'AWAITING_AI',
        maxScore: 30,
      },
    });
    const pending = await post('/assessments/interview/start', cookie).expect(409);
    expect(errorCode(pending)).toBe('PRACTICAL_PENDING');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('prático COMPLETED → 202 { assessmentId }, cria INTERVIEW AWAITING_AI maxScore 35 e enfileira interview.advance', async () => {
    const enrollment = await createEnrollment({ status: 'ASSESSING' });
    const cookie = await cookieFor(enrollment.userId);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    await createPracticalWithReview(enrollment.id);

    const res = await post('/assessments/interview/start', cookie).expect(202);
    const { assessmentId } = assessmentAcceptedSchema.parse(res.body);

    const assessment = await prisma.assessment.findUniqueOrThrow({ where: { id: assessmentId } });
    expect(assessment).toMatchObject({
      enrollmentId: enrollment.id,
      type: 'INTERVIEW',
      status: 'AWAITING_AI',
      maxScore: 35,
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith('interview.advance', { assessmentId });
  });

  it('chamar interview/start 2× (sequencial e em paralelo) devolve o mesmo assessmentId e enfileira só 1×', async () => {
    // Sequencial
    const e1 = await createEnrollment({ status: 'ASSESSING' });
    const c1 = await cookieFor(e1.userId);
    await createCompletedAssessment(e1.id, 'EXAM', 18);
    await createPracticalWithReview(e1.id);

    const first = await post('/assessments/interview/start', c1).expect(202);
    const second = await post('/assessments/interview/start', c1).expect(202);
    const id1 = assessmentAcceptedSchema.parse(first.body).assessmentId;
    const id2 = assessmentAcceptedSchema.parse(second.body).assessmentId;
    expect(id2).toBe(id1);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await prisma.assessment.count({ where: { enrollmentId: e1.id, type: 'INTERVIEW' } })).toBe(1);

    // Concorrente (Promise.all)
    enqueue.mockClear();
    const e2 = await createEnrollment({ status: 'ASSESSING' });
    const c2 = await cookieFor(e2.userId);
    await createCompletedAssessment(e2.id, 'EXAM', 18);
    await createPracticalWithReview(e2.id);

    const [p1, p2] = await Promise.all([
      post('/assessments/interview/start', c2),
      post('/assessments/interview/start', c2),
    ]);
    expect(p1.status).toBe(202);
    expect(p2.status).toBe(202);
    const pid1 = assessmentAcceptedSchema.parse(p1.body).assessmentId;
    const pid2 = assessmentAcceptedSchema.parse(p2.body).assessmentId;
    expect(pid2).toBe(pid1);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(await prisma.assessment.count({ where: { enrollmentId: e2.id, type: 'INTERVIEW' } })).toBe(1);
  });

  it('falha/timeout ao enfileirar no Redis → marca FAILED_AI e responde 503 QUEUE_UNAVAILABLE', async () => {
    const enrollment = await createEnrollment({ status: 'ASSESSING' });
    const cookie = await cookieFor(enrollment.userId);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    await createPracticalWithReview(enrollment.id);

    enqueue.mockRejectedValueOnce(new Error('Redis não respondeu em 5000ms'));

    const res = await post('/assessments/interview/start', cookie).expect(503);
    expect(errorCode(res)).toBe('QUEUE_UNAVAILABLE');
    expect(JSON.stringify(res.body)).not.toContain('Redis');

    const assessment = await prisma.assessment.findFirstOrThrow({
      where: { enrollmentId: enrollment.id, type: 'INTERVIEW' },
    });
    expect(assessment.status).toBe('FAILED_AI');
  });
});
