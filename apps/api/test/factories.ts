import { randomUUID } from 'node:crypto';
import argon2 from 'argon2';
import type { AssessmentType } from '@cp/shared/dto/assessment';
import type { TrailSlug } from '@cp/shared/public-code';
import type { EnrollmentStatus } from '@cp/shared/transitions';
import { loadDevEnv } from '../src/common/load-dev-env';
import { createPrismaClient, type PrismaClient } from '../src/prisma/prisma';

loadDevEnv();

export type TestUser = { id: string; name: string; email: string; role: 'STUDENT' | 'ADMIN' };
export type TestEnrollment = { id: string; userId: string; trail: TrailSlug; status: EnrollmentStatus };
export type TestAssessment = { id: string; enrollmentId: string; type: AssessmentType };

const MAX_SCORE_BY_TYPE: Record<AssessmentType, number> = {
  EXAM: 20,
  PRACTICAL: 30,
  INTERVIEW: 35,
};

const TRAIL_NAMES: Record<TrailSlug, string> = {
  'full-stack-engineer': 'Full Stack Engineer',
  'ai-engineer': 'AI Engineer',
  'data-engineer': 'Data Engineer',
};

let client: PrismaClient | null = null;

export function getTestPrisma(): PrismaClient {
  if (!client) {
    const url = process.env.DATABASE_URL_TEST;
    if (!url) {
      throw new Error('DATABASE_URL_TEST não definida para testes e2e');
    }
    client = createPrismaClient(url);
  }
  return client;
}

export async function disconnectTestPrisma(): Promise<void> {
  if (client) {
    await client.$disconnect();
    client = null;
  }
}

async function ensureTrail(slug: TrailSlug): Promise<{ id: string; slug: TrailSlug }> {
  const prisma = getTestPrisma();
  const trail = await prisma.trail.upsert({
    where: { slug },
    update: {},
    create: {
      slug,
      name: TRAIL_NAMES[slug],
      description: `Trilha ${TRAIL_NAMES[slug]}`,
      passingScore: 70,
    },
    select: { id: true, slug: true },
  });
  return { id: trail.id, slug: trail.slug as TrailSlug };
}

/** Cria um aluno (ou admin) com e-mail único. Com `password`, grava o hash argon2id real. */
export async function createUser(
  o: { role?: 'STUDENT' | 'ADMIN'; name?: string; password?: string } = {},
): Promise<TestUser> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);
  const user = await prisma.user.create({
    data: {
      name: o.name ?? `Usuário Teste ${suffix}`,
      email: `test-${suffix}@example.test`,
      passwordHash:
        o.password === undefined ? 'test-password-hash' : await argon2.hash(o.password, { type: argon2.argon2id }),
      role: o.role ?? 'STUDENT',
    },
    select: { id: true, name: true, email: true, role: true },
  });
  return user;
}

/** Cria uma matrícula. Padrão: trilha `full-stack-engineer`, status `IN_PROGRESS`, aluno novo. */
export async function createEnrollment(
  o: { trail?: TrailSlug; status?: EnrollmentStatus; userId?: string } = {},
): Promise<TestEnrollment> {
  const prisma = getTestPrisma();
  const trailSlug: TrailSlug = o.trail ?? 'full-stack-engineer';
  const userId = o.userId ?? (await createUser()).id;
  const trail = await ensureTrail(trailSlug);
  const enrollment = await prisma.enrollment.create({
    data: {
      userId,
      trailId: trail.id,
      status: o.status ?? 'IN_PROGRESS',
    },
    select: { id: true, userId: true, status: true },
  });
  return {
    id: enrollment.id,
    userId: enrollment.userId,
    trail: trail.slug,
    status: enrollment.status,
  };
}

export type TestTrailWithModules = {
  trailId: string;
  fundamentosId: string;
  nivel1Id: string;
  fundamentosLessonIds: string[];
  nivel1LessonIds: string[];
};

/** Fundamentos (3 aulas, position 1) e Nível 1 (position 2, exige Fundamentos com média ≥ 3, 1 aula). */
export async function createTrailWithModules(slug: TrailSlug): Promise<TestTrailWithModules> {
  const prisma = getTestPrisma();
  const trail = await ensureTrail(slug);
  const lesson = (key: string, position: number) => ({
    key: `${slug}-${key}`,
    title: `Aula ${key}`,
    type: 'TEXT' as const,
    durationSec: 600,
    position,
  });
  const fundamentos = await prisma.module.create({
    data: {
      key: `${slug}-fundamentos`,
      trailId: trail.id,
      title: 'Fundamentos',
      position: 1,
      lessons: { create: [lesson('fund-1', 1), lesson('fund-2', 2), lesson('fund-3', 3)] },
    },
    include: { lessons: { orderBy: { position: 'asc' }, select: { id: true } } },
  });
  const nivel1 = await prisma.module.create({
    data: {
      key: `${slug}-nivel-1`,
      trailId: trail.id,
      title: 'Nível 1',
      position: 2,
      unlockRequiresModuleId: fundamentos.id,
      unlockMinScore: 3,
      lessons: { create: [lesson('n1-1', 1)] },
    },
    include: { lessons: { orderBy: { position: 'asc' }, select: { id: true } } },
  });
  return {
    trailId: trail.id,
    fundamentosId: fundamentos.id,
    nivel1Id: nivel1.id,
    fundamentosLessonIds: fundamentos.lessons.map((l) => l.id),
    nivel1LessonIds: nivel1.lessons.map((l) => l.id),
  };
}

/** Conclui todas as aulas e grava checagens `DONE` com `aiLevel = avgLevel`. */
export async function completeAllLessons(enrollmentId: string, avgLevel = 4): Promise<void> {
  const prisma = getTestPrisma();
  const enrollment = await prisma.enrollment.findUniqueOrThrow({
    where: { id: enrollmentId },
    select: { trailId: true },
  });
  const lessons = await prisma.lesson.findMany({
    where: { module: { trailId: enrollment.trailId } },
    select: { id: true, durationSec: true },
  });
  const now = new Date();
  for (const lesson of lessons) {
    await prisma.lessonProgress.upsert({
      where: { enrollmentId_lessonId: { enrollmentId, lessonId: lesson.id } },
      update: { watchedSeconds: lesson.durationSec, completedAt: now },
      create: {
        enrollmentId,
        lessonId: lesson.id,
        watchedSeconds: lesson.durationSec,
        completedAt: now,
      },
    });
    await prisma.comprehensionCheck.create({
      data: {
        enrollmentId,
        lessonId: lesson.id,
        mode: 'TEXT',
        status: 'DONE',
        responseText: 'Explicação completa dos conceitos da aula para teste.',
        aiLevel: avgLevel,
        aiFeedback: 'Boa explicação.',
      },
    });
  }
}

/** Cria uma avaliação `COMPLETED` do tipo pedido, com a nota informada. */
export async function createCompletedAssessment(
  enrollmentId: string,
  type: AssessmentType,
  score: number,
): Promise<TestAssessment> {
  const prisma = getTestPrisma();
  const assessment = await prisma.assessment.create({
    data: {
      enrollmentId,
      type,
      status: 'COMPLETED',
      score,
      maxScore: MAX_SCORE_BY_TYPE[type],
      finishedAt: new Date(),
    },
    select: { id: true, enrollmentId: true, type: true },
  });
  return assessment;
}

/** Cria o prático `COMPLETED` com `PracticalSubmission` e `aiReview` (rubrica 5/4/4/3/4). */
export async function createPracticalWithReview(enrollmentId: string): Promise<TestAssessment> {
  const prisma = getTestPrisma();
  const assessment = await createCompletedAssessment(enrollmentId, 'PRACTICAL', 24);
  await prisma.practicalSubmission.create({
    data: {
      assessmentId: assessment.id,
      repoUrl: 'https://github.com/example/practical-solution',
      commitSha: '0123456789abcdef0123456789abcdef01234567',
      aiReview: {
        rubric: {
          architecture: 5,
          security: 4,
          codeQuality: 4,
          tests: 3,
          readme: 4,
        },
        comments: ['Boa estrutura e separação de camadas.'],
        skills: ['REST', 'PostgreSQL', 'TypeScript'],
        decisionPoints: ['Uso de índice parcial para matrícula ativa'],
      },
    },
  });
  return assessment;
}

/** Limpa as tabelas entre os testes. */
export async function resetDb(): Promise<void> {
  const prisma = getTestPrisma();
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "VerificationLog",
      "Certificate",
      "CertificateRelease",
      "SigningKey",
      "IntegrityEvent",
      "InterviewTurn",
      "PracticalAttempt",
      "PracticalSubmission",
      "AssessmentAnswer",
      "Assessment",
      "ComprehensionCheck",
      "LessonProgress",
      "Enrollment",
      "Question",
      "Lesson",
      "Module",
      "Trail",
      "User"
    CASCADE;
  `);
}
