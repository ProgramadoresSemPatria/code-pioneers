import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import {
  assessmentViewSchema,
  examStartResponseSchema,
  examSubmitResultSchema,
} from '@cp/shared/dto/assessment';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { variantSnapshotSchema } from '../src/assessments/variant-snapshot';
import { configureApp } from '../src/common/configure-app';
import { Prisma } from '@prisma/client';
import {
  completeAllLessons,
  createCompletedAssessment,
  createEnrollment,
  createPracticalWithReview,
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

describe('POST /assessments/:id/submit (e2e)', () => {
  let app: INestApplication;
  let http: Server;

  const cookieFor = async (userId: string): Promise<string> => {
    const token = await app
      .get(JwtService)
      .signAsync({ sub: userId, role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
    return `cp_session=${token}`;
  };

  async function startReadyExam() {
    await seedTrailLessonsAndQuestions();
    const enrollment = await createEnrollment({ trail: 'full-stack-engineer' });
    await completeAllLessons(enrollment.id);
    const cookie = await cookieFor(enrollment.userId);
    const startRes = await request(http)
      .post('/assessments/exam/start')
      .set('Cookie', cookie)
      .expect(200);
    const started = examStartResponseSchema.parse(startRes.body);
    return { enrollment, cookie, started };
  }

  /** Descobre o optionIndex exibido na variante que corresponde ao gabarito no banco. */
  async function buildCorrectAnswers(started: ReturnType<typeof examStartResponseSchema.parse>) {
    const prisma = getTestPrisma();
    const dbQuestions = await prisma.question.findMany({
      where: { id: { in: started.questions.map((q) => q.questionId) } },
    });
    const byId = new Map(dbQuestions.map((q) => [q.id, q]));

    return started.questions.map((q) => {
      const dbQ = byId.get(q.questionId)!;
      const origOptions = dbQ.options as string[];
      const correctText = origOptions[dbQ.answer]!;
      const displayedIndex = q.options.indexOf(correctText);
      expect(displayedIndex).toBeGreaterThanOrEqual(0);
      return { questionId: q.questionId, optionIndex: displayedIndex, timeSpentMs: 1200 };
    });
  }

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
    await request(http)
      .post('/assessments/00000000-0000-4000-8000-000000000000/submit')
      .send({ answers: [{ questionId: 'q1', optionIndex: 0, timeSpentMs: 100 }] })
      .expect(401);
  });

  it('avaliação inexistente ou de outro aluno → 404', async () => {
    const { started } = await startReadyExam();
    const otherUser = await createUser();
    const otherCookie = await cookieFor(otherUser.id);
    const answers = await buildCorrectAnswers(started);

    await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', otherCookie)
      .send({ answers })
      .expect(404);

    await request(http)
      .post('/assessments/00000000-0000-4000-8000-000000000000/submit')
      .set('Cookie', otherCookie)
      .send({ answers })
      .expect(404);
  });

  it('todas certas → 200 { score: 20, correct: 10, total: 10 } e segundo submit → 409 (Foco 4)', async () => {
    const { cookie, started } = await startReadyExam();
    const answers = await buildCorrectAnswers(started);

    const res = await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({ answers })
      .expect(200);

    expect(examSubmitResultSchema.parse(res.body)).toEqual({
      score: 20,
      correct: 10,
      total: 10,
    });

    const prisma = getTestPrisma();
    const assessment = await prisma.assessment.findUniqueOrThrow({
      where: { id: started.assessmentId },
      include: { answers: true },
    });
    expect(assessment.status).toBe('COMPLETED');
    expect(assessment.score).toBe(20);
    expect(assessment.finishedAt).not.toBeNull();
    expect(assessment.answers).toHaveLength(10);
    expect(assessment.answers.every((a) => a.isCorrect)).toBe(true);

    // Segundo submit → 409 ALREADY_SUBMITTED
    const second = await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({ answers })
      .expect(409);
    expect(second.body).toMatchObject({ error: { code: 'ALREADY_SUBMITTED' } });
  });

  it('dois submits simultâneos (Promise.all) → exatamente um 200 e um 409 (Foco 4)', async () => {
    const { cookie, started } = await startReadyExam();
    const answers = await buildCorrectAnswers(started);

    const [a, b] = await Promise.all([
      request(http).post(`/assessments/${started.assessmentId}/submit`).set('Cookie', cookie).send({ answers }),
      request(http).post(`/assessments/${started.assessmentId}/submit`).set('Cookie', cookie).send({ answers }),
    ]);

    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const savedAnswers = await getTestPrisma().assessmentAnswer.count({
      where: { assessmentId: started.assessmentId },
    });
    expect(savedAnswers).toBe(10);
  });

  it('6 certas e 4 erradas → 200 { score: 12, correct: 6, total: 10 }', async () => {
    const { cookie, started } = await startReadyExam();
    const answers = await buildCorrectAnswers(started);
    const mixed = answers.map((a, idx) =>
      idx < 6 ? a : { ...a, optionIndex: (a.optionIndex + 1) % 4 },
    );

    const res = await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({ answers: mixed })
      .expect(200);

    expect(res.body).toEqual({ score: 12, correct: 6, total: 10 });
  });

  it('questão fora da variante → 422 e não altera a prova', async () => {
    const { cookie, started } = await startReadyExam();
    const prisma = getTestPrisma();
    const variantIds = new Set(started.questions.map((q) => q.questionId));
    const outsideQuestion = await prisma.question.findFirstOrThrow({
      where: { reviewed: true, id: { notIn: [...variantIds] } },
    });

    const answers = await buildCorrectAnswers(started);
    answers[0] = { questionId: outsideQuestion.id, optionIndex: 0, timeSpentMs: 500 };

    await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({ answers })
      .expect(422);

    const assessment = await prisma.assessment.findUniqueOrThrow({
      where: { id: started.assessmentId },
      include: { answers: true },
    });
    expect(assessment.status).toBe('IN_PROGRESS');
    expect(assessment.answers).toHaveLength(0);
  });

  it('payload inválido (questionId repetido, menos/mais de 10 respostas ou optionIndex fora de 0..3) → 422', async () => {
    const { cookie, started } = await startReadyExam();
    const answers = await buildCorrectAnswers(started);
    const q0 = started.questions[0]!.questionId;

    // menos de 10 respostas (9)
    await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({ answers: answers.slice(0, 9) })
      .expect(422);

    // mais de 10 respostas (11)
    await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({ answers: [...answers, { questionId: 'extra', optionIndex: 0, timeSpentMs: 100 }] })
      .expect(422);

    // questionId repetido
    await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({
        answers: [
          { questionId: q0, optionIndex: 0, timeSpentMs: 100 },
          { questionId: q0, optionIndex: 1, timeSpentMs: 100 },
        ],
      })
      .expect(422);

    // optionIndex fora de 0..3
    await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({
        answers: [{ questionId: q0, optionIndex: 4, timeSpentMs: 100 }],
      })
      .expect(422);
  });

  it('matrícula fora de ASSESSING → 409 ENROLLMENT_NOT_ASSESSING sem alterar a prova', async () => {
    const { enrollment, cookie, started } = await startReadyExam();
    const answers = await buildCorrectAnswers(started);
    const prisma = getTestPrisma();

    await prisma.enrollment.update({
      where: { id: enrollment.id },
      data: { status: 'FAILED' },
    });

    const res = await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({ answers })
      .expect(409);

    expect(res.body).toMatchObject({
      error: { code: 'ENROLLMENT_NOT_ASSESSING' },
    });
    expect(typeof (res.body as { error: { message: unknown } }).error.message).toBe('string');

    const assessment = await prisma.assessment.findUniqueOrThrow({
      where: { id: started.assessmentId },
      include: { answers: true },
    });
    expect(assessment.status).toBe('IN_PROGRESS');
    expect(assessment.answers).toHaveLength(0);
  });
});

describe('GET /assessments/:id (e2e)', () => {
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
    await request(http)
      .get('/assessments/00000000-0000-4000-8000-000000000000')
      .expect(401);
  });

  it('aluno B consultando a avaliação do aluno A ou id inexistente → 404 (Foco 5)', async () => {
    const enrollmentA = await createEnrollment({ trail: 'full-stack-engineer' });
    const assessmentA = await createCompletedAssessment(enrollmentA.id, 'EXAM', 18);
    const userB = await createUser();
    const cookieB = await cookieFor(userB.id);

    await request(http)
      .get(`/assessments/${assessmentA.id}`)
      .set('Cookie', cookieB)
      .expect(404);

    await request(http)
      .get('/assessments/00000000-0000-4000-8000-000000000000')
      .set('Cookie', cookieB)
      .expect(404);
  });

  it('EXAM devolve AssessmentView sem seed nem answer', async () => {
    await seedTrailLessonsAndQuestions();
    const enrollment = await createEnrollment({ trail: 'full-stack-engineer' });
    await completeAllLessons(enrollment.id);
    const cookie = await cookieFor(enrollment.userId);

    const startRes = await request(http)
      .post('/assessments/exam/start')
      .set('Cookie', cookie)
      .expect(200);
    const { assessmentId } = examStartResponseSchema.parse(startRes.body);

    const res = await request(http)
      .get(`/assessments/${assessmentId}`)
      .set('Cookie', cookie)
      .expect(200);

    const view = assessmentViewSchema.parse(res.body);
    expect(view).toEqual({
      id: assessmentId,
      type: 'EXAM',
      status: 'IN_PROGRESS',
      score: null,
      maxScore: 20,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/"seed"|"answer"/);
  });

  it('PRACTICAL devolve review (rubric, comments, skills) sem expor decisionPoints', async () => {
    const enrollment = await createEnrollment({ trail: 'full-stack-engineer', status: 'ASSESSING' });
    const practical = await createPracticalWithReview(enrollment.id);
    const cookie = await cookieFor(enrollment.userId);

    const res = await request(http)
      .get(`/assessments/${practical.id}`)
      .set('Cookie', cookie)
      .expect(200);

    const view = assessmentViewSchema.parse(res.body);
    expect(view.id).toBe(practical.id);
    expect(view.type).toBe('PRACTICAL');
    expect(view.status).toBe('COMPLETED');
    expect(view.score).toBe(24);
    expect(view.maxScore).toBe(30);
    expect(view.review).toEqual({
      rubric: { architecture: 5, security: 4, codeQuality: 4, tests: 3, readme: 4 },
      comments: ['Boa estrutura e separação de camadas.'],
      skills: ['REST', 'PostgreSQL', 'TypeScript'],
    });
    expect(JSON.stringify(res.body)).not.toMatch(/decisionPoints/);
  });

  it('INTERVIEW devolve turns ordenados por turnNo sem expor rubricScores', async () => {
    const enrollment = await createEnrollment({ trail: 'full-stack-engineer', status: 'ASSESSING' });
    const interview = await createCompletedAssessment(enrollment.id, 'INTERVIEW', 28);
    const prisma = getTestPrisma();
    await prisma.interviewTurn.createMany({
      data: [
        {
          assessmentId: interview.id,
          turnNo: 2,
          speaker: 'CANDIDATE',
          text: 'Usei índice parcial para garantir unicidade só nas matrículas ativas.',
          rubricScores: { mastery: 5, codeConsistency: 5, depth: 4 },
        },
        {
          assessmentId: interview.id,
          turnNo: 1,
          speaker: 'AI',
          text: 'Por que você escolheu um índice parcial em Enrollment?',
        },
      ],
    });
    const cookie = await cookieFor(enrollment.userId);

    const res = await request(http)
      .get(`/assessments/${interview.id}`)
      .set('Cookie', cookie)
      .expect(200);

    const view = assessmentViewSchema.parse(res.body);
    expect(view).toEqual({
      id: interview.id,
      type: 'INTERVIEW',
      status: 'COMPLETED',
      score: 28,
      maxScore: 35,
      turns: [
        {
          turnNo: 1,
          speaker: 'AI',
          text: 'Por que você escolheu um índice parcial em Enrollment?',
        },
        {
          turnNo: 2,
          speaker: 'CANDIDATE',
          text: 'Usei índice parcial para garantir unicidade só nas matrículas ativas.',
        },
      ],
    });
    expect(JSON.stringify(res.body)).not.toMatch(/rubricScores/);
  });
});

describe('retrato da variante da prova (#28, e2e)', () => {
  let app: INestApplication;
  let http: Server;

  const cookieFor = async (userId: string): Promise<string> => {
    const token = await app
      .get(JwtService)
      .signAsync({ sub: userId, role: 'STUDENT', sv: 0 }, { algorithm: 'HS256', expiresIn: '1h' });
    return `cp_session=${token}`;
  };

  async function startReadyExam() {
    const trail = await seedTrailLessonsAndQuestions();
    const enrollment = await createEnrollment({ trail: 'full-stack-engineer' });
    await completeAllLessons(enrollment.id);
    const cookie = await cookieFor(enrollment.userId);
    const res = await request(http).post('/assessments/exam/start').set('Cookie', cookie).expect(200);
    return { trail, cookie, res, started: examStartResponseSchema.parse(res.body) };
  }

  /** Respostas certas segundo o gabarito ORIGINAL (lido do banco antes de qualquer mutação). */
  async function originalCorrectAnswers(started: ReturnType<typeof examStartResponseSchema.parse>) {
    const rows = await getTestPrisma().question.findMany({
      where: { id: { in: started.questions.map((q) => q.questionId) } },
    });
    const byId = new Map(rows.map((q) => [q.id, q]));
    return started.questions.map((q) => {
      const row = byId.get(q.questionId)!;
      const text = (row.options as string[])[row.answer]!;
      return { questionId: q.questionId, optionIndex: q.options.indexOf(text), timeSpentMs: 900 };
    });
  }

  /** Simula um `pnpm db:seed` com a prova aberta: muda texto/gabarito das sorteadas e mexe no pool. */
  async function simulateSeed(
    trailId: string,
    started: ReturnType<typeof examStartResponseSchema.parse>,
  ) {
    const prisma = getTestPrisma();
    const drawn = started.questions.map((q) => q.questionId);
    const drawnRows = await prisma.question.findMany({ where: { id: { in: drawn } } });
    for (const row of drawnRows) {
      await prisma.question.update({
        where: { id: row.id },
        data: {
          statement: `${row.statement} (REVISADA)`,
          options: ['Nova A', 'Nova B', 'Nova C', 'Nova D'],
          answer: (row.answer + 1) % 4,
        },
      });
    }
    // Remove questões revisadas que não foram sorteadas e adiciona outras.
    await prisma.question.deleteMany({ where: { trailId, id: { notIn: drawn } } });
    await prisma.question.createMany({
      data: Array.from({ length: 3 }, (_, i) => ({
        key: `full-stack-engineer:novo-${i}`,
        trailId,
        difficulty: 'HARD' as const,
        statement: `Questão nova ${i}?`,
        options: ['a', 'b', 'c', 'd'],
        answer: 0,
        source: 'HUMAN' as const,
        reviewed: true,
      })),
    });
  }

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

  it('grava o retrato com 10 questões no start', async () => {
    const { started } = await startReadyExam();
    const row = await getTestPrisma().assessment.findUniqueOrThrow({
      where: { id: started.assessmentId },
    });
    const snapshot = variantSnapshotSchema.parse(row.variantSnapshot);
    expect(snapshot.questions).toHaveLength(10);
    expect(snapshot.questions.map((q) => q.questionId)).toEqual(
      started.questions.map((q) => q.questionId),
    );
  });

  it('retomada mostra o mesmo enunciado e as mesmas alternativas depois de o seed mudar o banco', async () => {
    const { trail, cookie, res, started } = await startReadyExam();
    await simulateSeed(trail.id, started);

    const again = await request(http).post('/assessments/exam/start').set('Cookie', cookie).expect(200);
    expect(again.body).toEqual(res.body);
    expect(JSON.stringify(again.body)).not.toMatch(/"answer"/);
    expect(JSON.stringify(again.body)).not.toMatch(/variantSnapshot/);
  });

  it('submit corrige pelo retrato (gabarito original) mesmo com o gabarito alterado no banco', async () => {
    const { trail, cookie, started } = await startReadyExam();
    const answers = await originalCorrectAnswers(started);
    await simulateSeed(trail.id, started);

    const res = await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({ answers })
      .expect(200);
    expect(examSubmitResultSchema.parse(res.body)).toEqual({ score: 20, correct: 10, total: 10 });
  });

  it('prova sem retrato (aberta antes da migration) retoma e corrige pelo pool atual', async () => {
    const { cookie, res, started } = await startReadyExam();
    const answers = await originalCorrectAnswers(started);
    await getTestPrisma().assessment.update({
      where: { id: started.assessmentId },
      data: { variantSnapshot: Prisma.DbNull },
    });

    const again = await request(http).post('/assessments/exam/start').set('Cookie', cookie).expect(200);
    expect(again.body).toEqual(res.body);

    const submit = await request(http)
      .post(`/assessments/${started.assessmentId}/submit`)
      .set('Cookie', cookie)
      .send({ answers })
      .expect(200);
    expect(examSubmitResultSchema.parse(submit.body)).toEqual({ score: 20, correct: 10, total: 10 });
  });
});
