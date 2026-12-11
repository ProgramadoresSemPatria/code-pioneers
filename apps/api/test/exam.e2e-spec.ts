import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { examStartResponseSchema } from '@cp/shared/dto/assessment';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/common/configure-app';
import {
  completeAllLessons,
  createCompletedAssessment,
  createEnrollment,
  createUser,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
  type TestEnrollment,
} from './factories';

async function seedTrailLessonsAndQuestions(trailSlug: 'full-stack-engineer' = 'full-stack-engineer') {
  const prisma = getTestPrisma();
  const trail = await prisma.trail.upsert({
    where: { slug: trailSlug },
    update: {},
    create: {
      slug: trailSlug,
      name: 'Full Stack Engineer',
      description: 'Trilha Full Stack para testes de prova',
      passingScore: 70,
    },
  });

  const fund = await prisma.module.create({
    data: { key: `${trailSlug}:fundamentos`, trailId: trail.id, title: 'Fundamentos', position: 1 },
  });
  const n1 = await prisma.module.create({
    data: {
      key: `${trailSlug}:nivel-1`,
      trailId: trail.id,
      title: 'Nível 1',
      position: 2,
      unlockRequiresModuleId: fund.id,
      unlockMinScore: 3,
    },
  });

  await prisma.lesson.createMany({
    data: [
      { key: `${trailSlug}:f1`, moduleId: fund.id, title: 'F1', type: 'TEXT', durationSec: 600, position: 1 },
      { key: `${trailSlug}:f2`, moduleId: fund.id, title: 'F2', type: 'TEXT', durationSec: 600, position: 2 },
      { key: `${trailSlug}:f3`, moduleId: fund.id, title: 'F3', type: 'TEXT', durationSec: 600, position: 3 },
      { key: `${trailSlug}:n1`, moduleId: n1.id, title: 'N1', type: 'TEXT', durationSec: 600, position: 1 },
      { key: `${trailSlug}:n2`, moduleId: n1.id, title: 'N2', type: 'TEXT', durationSec: 600, position: 2 },
      { key: `${trailSlug}:n3`, moduleId: n1.id, title: 'N3', type: 'TEXT', durationSec: 600, position: 3 },
    ],
  });

  const diffs = [
    ...Array.from({ length: 8 }, () => 'EASY' as const),
    ...Array.from({ length: 8 }, () => 'MEDIUM' as const),
    ...Array.from({ length: 4 }, () => 'HARD' as const),
  ];

  await prisma.question.createMany({
    data: diffs.map((difficulty, idx) => ({
      key: `${trailSlug}:q-${String(idx + 1).padStart(2, '0')}`,
      trailId: trail.id,
      moduleId: idx < 10 ? fund.id : n1.id,
      difficulty,
      statement: `Questão ${idx + 1} (${difficulty}) sobre engenharia de software?`,
      options: [`Opção A-${idx + 1}`, `Opção B-${idx + 1}`, `Opção C-${idx + 1}`, `Opção D-${idx + 1}`],
      answer: idx % 4,
      source: 'HUMAN',
      reviewed: true,
    })),
  });

  // Questão não revisada: nunca pode entrar na prova
  await prisma.question.create({
    data: {
      key: `${trailSlug}:q-unreviewed`,
      trailId: trail.id,
      moduleId: fund.id,
      difficulty: 'EASY',
      statement: 'Questão não revisada que nunca deve aparecer na prova.',
      options: ['X1', 'X2', 'X3', 'X4'],
      answer: 0,
      source: 'AI',
      reviewed: false,
    },
  });

  return trail;
}

describe('POST /assessments/exam/start (e2e)', () => {
  let app: INestApplication;
  let http: Server;

  const cookieFor = async (userId: string): Promise<string> => {
    const token = await app
      .get(JwtService)
      .signAsync({ sub: userId, role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
    return `cp_session=${token}`;
  };

  beforeAll(async () => {
    process.env.VARIANT_SECRET ??= 'segredo-variante-teste-0123456789';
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

  it('sem sessão → 401', async () => {
    await request(http).post('/assessments/exam/start').expect(401);
  });

  it('sem matrícula ativa → 404', async () => {
    const user = await createUser();
    const cookie = await cookieFor(user.id);
    const res = await request(http).post('/assessments/exam/start').set('Cookie', cookie).expect(404);
    expect(res.body).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });

  it('sem todas as aulas concluídas → 403 LESSONS_INCOMPLETE', async () => {
    await seedTrailLessonsAndQuestions();
    const enrollment = await createEnrollment({ trail: 'full-stack-engineer' });
    const cookie = await cookieFor(enrollment.userId);

    const res = await request(http).post('/assessments/exam/start').set('Cookie', cookie).expect(403);
    expect(res.body).toMatchObject({ error: { code: 'LESSONS_INCOMPLETE' } });
  });

  it('com todas as aulas concluídas → 200 com 10 questões (4/4/2), sem answer/seed, e muda matrícula para ASSESSING', async () => {
    await seedTrailLessonsAndQuestions();
    const enrollment: TestEnrollment = await createEnrollment({ trail: 'full-stack-engineer' });
    await completeAllLessons(enrollment.id);
    const cookie = await cookieFor(enrollment.userId);

    const res = await request(http).post('/assessments/exam/start').set('Cookie', cookie).expect(200);
    const parsed = examStartResponseSchema.parse(res.body);

    expect(parsed.questions).toHaveLength(10);
    // Foco de revisão 5: nunca expõe gabarito nem seed
    const rawBody = JSON.stringify(res.body);
    expect(rawBody).not.toMatch(/"answer"/);
    expect(rawBody).not.toMatch(/"seed"/);

    // Confere mix 4/4/2 e que nenhuma questão unreviewed entrou
    const prisma = getTestPrisma();
    const dbQuestions = await prisma.question.findMany({
      where: { id: { in: parsed.questions.map((q) => q.questionId) } },
    });
    expect(dbQuestions).toHaveLength(10);
    expect(dbQuestions.every((q) => q.reviewed)).toBe(true);
    const countDiff = (d: string) => dbQuestions.filter((q) => q.difficulty === d).length;
    expect({ EASY: countDiff('EASY'), MEDIUM: countDiff('MEDIUM'), HARD: countDiff('HARD') }).toEqual({
      EASY: 4,
      MEDIUM: 4,
      HARD: 2,
    });

    // Confere matrícula em ASSESSING e seed gravada no banco
    const updatedEnrollment = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollment.id } });
    expect(updatedEnrollment.status).toBe('ASSESSING');

    const assessment = await prisma.assessment.findUniqueOrThrow({ where: { id: parsed.assessmentId } });
    expect(assessment.status).toBe('IN_PROGRESS');
    expect(assessment.seed).toBeTruthy();
    expect(assessment.maxScore).toBe(20);
    expect(assessment.rubricVersion).toBe('exam.v1');
    expect(assessment.aiModel).toBe('none');
  });

  it('start duas vezes (sequencial e simultâneo com Promise.all) devolve exatamente a mesma prova', async () => {
    await seedTrailLessonsAndQuestions();
    const enrollment = await createEnrollment({ trail: 'full-stack-engineer' });
    await completeAllLessons(enrollment.id);
    const cookie = await cookieFor(enrollment.userId);

    const [a, b] = await Promise.all([
      request(http).post('/assessments/exam/start').set('Cookie', cookie),
      request(http).post('/assessments/exam/start').set('Cookie', cookie),
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body).toEqual(a.body);

    const c = await request(http).post('/assessments/exam/start').set('Cookie', cookie).expect(200);
    expect(c.body).toEqual(a.body);
  });

  it('prova já COMPLETED → 409 ALREADY_SUBMITTED', async () => {
    await seedTrailLessonsAndQuestions();
    const enrollment = await createEnrollment({ trail: 'full-stack-engineer', status: 'ASSESSING' });
    await completeAllLessons(enrollment.id);
    await createCompletedAssessment(enrollment.id, 'EXAM', 18);
    const cookie = await cookieFor(enrollment.userId);

    const res = await request(http).post('/assessments/exam/start').set('Cookie', cookie).expect(409);
    expect(res.body).toMatchObject({ error: { code: 'ALREADY_SUBMITTED' } });
  });
});
