import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { apiErrorSchema, registerResponseSchema } from '@cp/shared/dto/auth';
import { finalizeResultSchema } from '@cp/shared/dto/result';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import {
  createCompletedAssessment,
  createEnrollment,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

const PASSWORD = 'senha-forte-123';
let seq = 0;
const nextIp = (): string => `10.16.${(seq >> 8) & 255}.${++seq & 255}`;

describe('POST /enrollments/:id/finalize (e2e)', () => {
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
  });

  afterAll(async () => {
    await app.close();
    await disconnectTestPrisma();
  });

  const call = (method: 'post', path: string, cookie?: string) => {
    const r = request(http)[method](path).set('X-Forwarded-For', nextIp());
    return cookie ? r.set('Cookie', cookie) : r;
  };

  const errorCode = (res: request.Response): string => {
    expect(apiErrorSchema.safeParse(res.body).success).toBe(true);
    return (res.body as { error: { code: string } }).error.code;
  };

  async function registerStudent() {
    const res = await call('post', '/auth/register')
      .send({
        name: 'Ana Silva',
        email: `ana-${Math.random().toString(36).slice(2)}@example.com`,
        password: PASSWORD,
      })
      .expect(201);
    const user = registerResponseSchema.parse(res.body);
    const cookie = (res.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('cp_session='))!
      .split(';')[0]!;
    return { user, cookie };
  }

  /** Monta trilha com 3 aulas concluídas e níveis de checagem dados (ex.: [4, 4, 3] → tracking = 13). */
  async function setupEnrollmentWithTracking(
    userId: string,
    levels: [number, number, number] = [4, 4, 3],
  ) {
    const enrollment = await createEnrollment({ userId, status: 'ASSESSING' });
    const trail = await prisma.trail.findUniqueOrThrow({ where: { slug: enrollment.trail } });
    const suffix = Math.random().toString(36).slice(2, 8);
    const mod = await prisma.module.create({
      data: {
        key: `${enrollment.trail}-mod-${suffix}`,
        trailId: trail.id,
        title: 'Fundamentos',
        position: 1,
        lessons: {
          create: [1, 2, 3].map((pos) => ({
            key: `${enrollment.trail}-l${pos}-${suffix}`,
            title: `Aula ${pos}`,
            type: 'TEXT',
            durationSec: 600,
            position: pos,
          })),
        },
      },
      include: { lessons: { orderBy: { position: 'asc' } } },
    });

    const now = new Date();
    for (let i = 0; i < mod.lessons.length; i++) {
      const lesson = mod.lessons[i]!;
      await prisma.lessonProgress.create({
        data: {
          enrollmentId: enrollment.id,
          lessonId: lesson.id,
          watchedSeconds: lesson.durationSec,
          completedAt: now,
        },
      });
      await prisma.comprehensionCheck.create({
        data: {
          enrollmentId: enrollment.id,
          lessonId: lesson.id,
          mode: 'TEXT',
          status: 'DONE',
          responseText: 'Explicação completa dos conceitos da aula para teste.',
          aiLevel: levels[i]!,
          aiFeedback: 'Boa explicação.',
        },
      });
    }

    return enrollment;
  }

  it('sem sessão → 401', async () => {
    const res = await call('post', '/enrollments/00000000-0000-4000-8000-000000000000/finalize')
      .send({ shareEvidence: true })
      .expect(401);
    expect(errorCode(res)).toBe('UNAUTHORIZED');
  });

  it('matrícula de outro aluno ou inexistente → 404', async () => {
    const a = await registerStudent();
    const b = await registerStudent();
    const enrollmentA = await setupEnrollmentWithTracking(a.user.id);

    const other = await call('post', `/enrollments/${enrollmentA.id}/finalize`, b.cookie)
      .send({ shareEvidence: true })
      .expect(404);
    const missing = await call('post', '/enrollments/00000000-0000-4000-8000-000000000000/finalize', b.cookie)
      .send({ shareEvidence: true })
      .expect(404);
    expect(other.body).toEqual(missing.body);
    expect(errorCode(other)).toBe('NOT_FOUND');
  });

  it('body inválido (sem shareEvidence booleano) → 400 VALIDATION_ERROR', async () => {
    const { user, cookie } = await registerStudent();
    const enrollment = await setupEnrollmentWithTracking(user.id);

    const r1 = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({})
      .expect(400);
    expect(errorCode(r1)).toBe('VALIDATION_ERROR');

    const r2 = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: 'sim' })
      .expect(400);
    expect(errorCode(r2)).toBe('VALIDATION_ERROR');

    const r3 = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: true, extra: 1 })
      .expect(400);
    expect(errorCode(r3)).toBe('VALIDATION_ERROR');
  });

  it('faltando qualquer uma das 3 avaliações ou alguma não COMPLETED → 409 ASSESSMENTS_PENDING', async () => {
    const { user, cookie } = await registerStudent();
    const enrollment = await setupEnrollmentWithTracking(user.id);

    await createCompletedAssessment(enrollment.id, 'EXAM', 17);
    await createCompletedAssessment(enrollment.id, 'PRACTICAL', 27);
    // Sem INTERVIEW ainda
    const missingInterview = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: true })
      .expect(409);
    expect(errorCode(missingInterview)).toBe('ASSESSMENTS_PENDING');

    // INTERVIEW criada, porém ainda AWAITING_AI
    await prisma.assessment.create({
      data: {
        enrollmentId: enrollment.id,
        type: 'INTERVIEW',
        status: 'AWAITING_AI',
        maxScore: 35,
      },
    });
    const pendingInterview = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: true })
      .expect(409);
    expect(errorCode(pendingInterview)).toBe('ASSESSMENTS_PENDING');
  });

  it('aprovado com distinção (17/27/31/13 → total 88): grava shareEvidence, finishedAt e status APPROVED', async () => {
    const { user, cookie } = await registerStudent();
    const enrollment = await setupEnrollmentWithTracking(user.id, [4, 4, 3]);
    await createCompletedAssessment(enrollment.id, 'EXAM', 17);
    await createCompletedAssessment(enrollment.id, 'PRACTICAL', 27);
    await createCompletedAssessment(enrollment.id, 'INTERVIEW', 31);

    const res = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: true })
      .expect(200);

    const body = finalizeResultSchema.parse(res.body);
    expect(body).toMatchObject({
      result: 'passed',
      total: 88,
      level: 'distinction',
      breakdown: { exam: 17, practical: 27, interview: 31, tracking: 13 },
      failedStages: [],
    });

    const updated = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(updated.status).toBe('APPROVED');
    expect(updated.shareEvidence).toBe(true);
    expect(updated.finishedAt).not.toBeNull();
  });

  it('reprovado por mínimo em uma etapa (entrevista 17, total ≥ 70): status FAILED, sem release e libera nova matrícula', async () => {
    const { user, cookie } = await registerStudent();
    const enrollment = await setupEnrollmentWithTracking(user.id, [4, 4, 3]);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    await createCompletedAssessment(enrollment.id, 'PRACTICAL', 26);
    await createCompletedAssessment(enrollment.id, 'INTERVIEW', 17);

    const res = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: false })
      .expect(200);

    const body = finalizeResultSchema.parse(res.body);
    expect(body).toEqual({
      result: 'failed',
      total: 74,
      level: null,
      breakdown: { exam: 18, practical: 26, interview: 17, tracking: 13 },
      failedStages: ['interview'],
    });
    expect(body.release).toBeUndefined();

    const updated = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(updated.status).toBe('FAILED');
    expect(updated.shareEvidence).toBe(false);
    expect(updated.finishedAt).not.toBeNull();

    // Nova matrícula ativa permitida para o mesmo aluno após FAILED
    const newEnrollment = await call('post', '/enrollments', cookie)
      .send({ trailSlug: enrollment.trail })
      .expect(201);
    expect(newEnrollment.body).toMatchObject({ status: 'IN_PROGRESS' });
  });
});
