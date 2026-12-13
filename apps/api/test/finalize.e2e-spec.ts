import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Prisma } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiErrorSchema, registerResponseSchema } from '@cp/shared/dto/auth';
import { finalizeResultSchema, releaseViewSchema, type ReleaseViewDto } from '@cp/shared/dto/result';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import {
  createCompletedAssessment,
  createEnrollment,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

const { createReleaseMock } = vi.hoisted(() => ({
  createReleaseMock: vi.fn<(tx: Prisma.TransactionClient, enrollmentId: string) => Promise<ReleaseViewDto>>(),
}));

vi.mock('../src/certificates/release.service', () => ({
  createRelease: createReleaseMock,
}));

const PASSWORD = 'senha-forte-123';
const PUBLIC_WEB_URL = process.env.PUBLIC_WEB_URL ?? 'http://localhost:3000';
let seq = 0;
const nextIp = (): string => `10.16.${(seq >> 8) & 255}.${++seq & 255}`;

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Implementação fake fiel ao contrato da T17: grava apenas hashes em `CertificateRelease` dentro da `tx`. */
async function fakeCreateRelease(
  tx: Prisma.TransactionClient,
  enrollmentId: string,
): Promise<ReleaseViewDto> {
  const token = randomBytes(32).toString('base64url');
  const code = 'ABCD-EFGH-2345';
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await tx.certificateRelease.upsert({
    where: { enrollmentId },
    create: {
      enrollmentId,
      tokenHash: sha256(token),
      codeHash: sha256(code.replace(/-/g, '')),
      expiresAt,
      attempts: 0,
    },
    update: {
      tokenHash: sha256(token),
      codeHash: sha256(code.replace(/-/g, '')),
      expiresAt,
      attempts: 0,
      usedAt: null,
    },
  });
  return {
    url: `${PUBLIC_WEB_URL}/certificado/liberar/${token}`,
    code,
    expiresAt: expiresAt.toISOString(),
  };
}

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
    createReleaseMock.mockReset();
    createReleaseMock.mockImplementation(fakeCreateRelease);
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

  it('aprovado com distinção (17/27/31/13 → total 88): grava APPROVED, cria release e não salva segredo em texto', async () => {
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
    expect(body.release).toBeDefined();
    const release = releaseViewSchema.parse(body.release);
    expect(release.url.startsWith(`${PUBLIC_WEB_URL}/certificado/liberar/`)).toBe(true);
    expect(createReleaseMock).toHaveBeenCalledTimes(1);

    const updated = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(updated.status).toBe('APPROVED');
    expect(updated.shareEvidence).toBe(true);
    expect(updated.finishedAt).not.toBeNull();

    // Registro no banco não contém token nem código em texto (Foco de revisão 6)
    const token = release.url.split('/').pop()!;
    const dbRelease = await prisma.certificateRelease.findUniqueOrThrow({
      where: { enrollmentId: enrollment.id },
    });
    const serialized = JSON.stringify(dbRelease);
    expect(serialized).not.toContain(token);
    expect(serialized).not.toContain(release.code);
    expect(serialized).not.toContain(release.code.replace(/-/g, ''));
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
    expect(createReleaseMock).not.toHaveBeenCalled();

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

  it('idempotência (Foco 4): finalizar 2× retorna mesmo resultado, 2ª chamada sem release e apenas 1 CertificateRelease', async () => {
    const { user, cookie } = await registerStudent();
    const enrollment = await setupEnrollmentWithTracking(user.id, [4, 4, 3]);
    await createCompletedAssessment(enrollment.id, 'EXAM', 17);
    await createCompletedAssessment(enrollment.id, 'PRACTICAL', 27);
    await createCompletedAssessment(enrollment.id, 'INTERVIEW', 31);

    const first = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: true })
      .expect(200);
    const firstBody = finalizeResultSchema.parse(first.body);
    expect(firstBody.release).toBeDefined();

    const afterFirst = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(afterFirst.shareEvidence).toBe(true);
    expect(afterFirst.finishedAt).not.toBeNull();

    // Segunda chamada já em APPROVED → mesmo resultado recalculado, sem release e sem sobrescrever shareEvidence/finishedAt
    const second = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: false })
      .expect(200);
    const secondBody = finalizeResultSchema.parse(second.body);
    expect(secondBody).toEqual({
      result: 'passed',
      total: 88,
      level: 'distinction',
      breakdown: { exam: 17, practical: 27, interview: 31, tracking: 13 },
      failedStages: [],
    });
    expect(secondBody.release).toBeUndefined();
    expect(createReleaseMock).toHaveBeenCalledTimes(1);
    expect(await prisma.certificateRelease.count({ where: { enrollmentId: enrollment.id } })).toBe(1);

    const afterSecond = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(afterSecond.shareEvidence).toBe(true);
    expect(afterSecond.finishedAt?.getTime()).toBe(afterFirst.finishedAt?.getTime());

    // Também idempotente quando a matrícula já estiver CERTIFIED
    await prisma.enrollment.update({ where: { id: enrollment.id }, data: { status: 'CERTIFIED' } });
    const third = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: true })
      .expect(200);
    const thirdBody = finalizeResultSchema.parse(third.body);
    expect(thirdBody.release).toBeUndefined();
    expect(thirdBody.total).toBe(88);
    expect(createReleaseMock).toHaveBeenCalledTimes(1);
  });

  it('idempotência em matrícula já FAILED → 200 com mesmo resultado e sem release', async () => {
    const { user, cookie } = await registerStudent();
    const enrollment = await setupEnrollmentWithTracking(user.id, [4, 4, 3]);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    await createCompletedAssessment(enrollment.id, 'PRACTICAL', 26);
    await createCompletedAssessment(enrollment.id, 'INTERVIEW', 17);

    await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: false })
      .expect(200);

    const second = await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: false })
      .expect(200);
    const secondBody = finalizeResultSchema.parse(second.body);
    expect(secondBody.result).toBe('failed');
    expect(secondBody.failedStages).toEqual(['interview']);
    expect(secondBody.release).toBeUndefined();
    expect(createReleaseMock).not.toHaveBeenCalled();
  });

  it('duplo clique concorrente (Promise.all): ambos 200, exatamente 1 com release e 1 CertificateRelease no banco', async () => {
    const { user, cookie } = await registerStudent();
    const enrollment = await setupEnrollmentWithTracking(user.id, [4, 4, 3]);
    await createCompletedAssessment(enrollment.id, 'EXAM', 17);
    await createCompletedAssessment(enrollment.id, 'PRACTICAL', 27);
    await createCompletedAssessment(enrollment.id, 'INTERVIEW', 31);

    const [r1, r2] = await Promise.all([
      call('post', `/enrollments/${enrollment.id}/finalize`, cookie).send({ shareEvidence: true }),
      call('post', `/enrollments/${enrollment.id}/finalize`, cookie).send({ shareEvidence: true }),
    ]);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const b1 = finalizeResultSchema.parse(r1.body);
    const b2 = finalizeResultSchema.parse(r2.body);
    expect(b1.total).toBe(88);
    expect(b2.total).toBe(88);

    const withRelease = [b1, b2].filter((b) => b.release !== undefined);
    const withoutRelease = [b1, b2].filter((b) => b.release === undefined);
    expect(withRelease).toHaveLength(1);
    expect(withoutRelease).toHaveLength(1);
    expect(createReleaseMock).toHaveBeenCalledTimes(1);
    expect(await prisma.certificateRelease.count({ where: { enrollmentId: enrollment.id } })).toBe(1);
  });

  it('se createRelease falhar na transação, faz rollback e mantém matrícula em ASSESSING', async () => {
    const { user, cookie } = await registerStudent();
    const enrollment = await setupEnrollmentWithTracking(user.id, [4, 4, 3]);
    await createCompletedAssessment(enrollment.id, 'EXAM', 17);
    await createCompletedAssessment(enrollment.id, 'PRACTICAL', 27);
    await createCompletedAssessment(enrollment.id, 'INTERVIEW', 31);

    createReleaseMock.mockRejectedValueOnce(new Error('falha simulada na liberação'));

    await call('post', `/enrollments/${enrollment.id}/finalize`, cookie)
      .send({ shareEvidence: true })
      .expect(500);

    const persisted = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(persisted.status).toBe('ASSESSING');
    expect(persisted.finishedAt).toBeNull();
  });

  it('caminho idempotente respeita o status gravado (FAILED → failed/null; APPROVED → passed) sem sobrescrever nada', async () => {
    // Caso 1: matrícula gravada como FAILED mesmo se notas periféricas somassem >= 70
    const s1 = await registerStudent();
    const failedFinishedAt = new Date('2026-12-01T12:00:00.000Z');
    const eFailed = await setupEnrollmentWithTracking(s1.user.id, [4, 4, 3]);
    await createCompletedAssessment(eFailed.id, 'EXAM', 17);
    await createCompletedAssessment(eFailed.id, 'PRACTICAL', 27);
    await createCompletedAssessment(eFailed.id, 'INTERVIEW', 31);
    await prisma.enrollment.update({
      where: { id: eFailed.id },
      data: { status: 'FAILED', shareEvidence: false, finishedAt: failedFinishedAt },
    });

    const resFailed = await call('post', `/enrollments/${eFailed.id}/finalize`, s1.cookie)
      .send({ shareEvidence: true })
      .expect(200);
    const bodyFailed = finalizeResultSchema.parse(resFailed.body);
    expect(bodyFailed.result).toBe('failed');
    expect(bodyFailed.level).toBeNull();
    expect(bodyFailed.release).toBeUndefined();
    expect(createReleaseMock).not.toHaveBeenCalled();

    const persistedFailed = await prisma.enrollment.findUniqueOrThrow({ where: { id: eFailed.id } });
    expect(persistedFailed.status).toBe('FAILED');
    expect(persistedFailed.shareEvidence).toBe(false);
    expect(persistedFailed.finishedAt?.getTime()).toBe(failedFinishedAt.getTime());

    // Caso 2: matrícula gravada como APPROVED mesmo se dado periférico divergisse abaixo do mínimo
    const s2 = await registerStudent();
    const approvedFinishedAt = new Date('2026-12-02T12:00:00.000Z');
    const eApproved = await setupEnrollmentWithTracking(s2.user.id, [4, 4, 3]);
    await createCompletedAssessment(eApproved.id, 'EXAM', 18);
    await createCompletedAssessment(eApproved.id, 'PRACTICAL', 26);
    await createCompletedAssessment(eApproved.id, 'INTERVIEW', 17);
    await prisma.enrollment.update({
      where: { id: eApproved.id },
      data: { status: 'APPROVED', shareEvidence: true, finishedAt: approvedFinishedAt },
    });

    const resApproved = await call('post', `/enrollments/${eApproved.id}/finalize`, s2.cookie)
      .send({ shareEvidence: false })
      .expect(200);
    const bodyApproved = finalizeResultSchema.parse(resApproved.body);
    expect(bodyApproved.result).toBe('passed');
    expect(bodyApproved.level).toBe('approved');
    expect(bodyApproved.release).toBeUndefined();
    expect(createReleaseMock).not.toHaveBeenCalled();

    const persistedApproved = await prisma.enrollment.findUniqueOrThrow({ where: { id: eApproved.id } });
    expect(persistedApproved.status).toBe('APPROVED');
    expect(persistedApproved.shareEvidence).toBe(true);
    expect(persistedApproved.finishedAt?.getTime()).toBe(approvedFinishedAt.getTime());
  });
});
