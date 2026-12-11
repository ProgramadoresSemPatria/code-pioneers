import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ExamStartResponse } from '@cp/shared/dto/assessment';
import { buildExamVariant, type Difficulty, type ExamPoolItem } from '@cp/shared/exam-variant';
import { STAGE_MAX } from '@cp/shared/score';
import { assertTransition } from '@cp/shared/transitions';
import { AppError } from '../common/errors';
import { PrismaClient, type Prisma } from '../prisma/prisma';
import { deriveVariantSeed } from './variant-seed';

const ACTIVE_ENROLLMENT_STATUSES = ['IN_PROGRESS', 'ASSESSING', 'APPROVED', 'CERTIFIED'] as const;

type ReviewedQuestion = {
  id: string;
  difficulty: Difficulty;
  statement: string;
  options: string[];
  answer: number;
};

function parseOptions(raw: Prisma.JsonValue, questionId: string): string[] {
  if (!Array.isArray(raw) || !raw.every((x): x is string => typeof x === 'string')) {
    throw new AppError(500, 'INTERNAL', `Alternativas inválidas na questão ${questionId}.`);
  }
  return raw;
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === 'P2002';
}

@Injectable()
export class ExamService {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async startExam(userId: string): Promise<ExamStartResponse> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { userId, status: { in: [...ACTIVE_ENROLLMENT_STATUSES] } },
      select: { id: true, trailId: true, status: true },
    });
    if (!enrollment) {
      throw new AppError(404, 'NOT_FOUND', 'Matrícula ativa não encontrada.');
    }

    const existing = await this.prisma.assessment.findUnique({
      where: { enrollmentId_type: { enrollmentId: enrollment.id, type: 'EXAM' } },
      select: { id: true, status: true, seed: true },
    });
    if (existing) {
      return this.resolveExistingExam(enrollment.trailId, existing);
    }

    if (enrollment.status !== 'IN_PROGRESS' && enrollment.status !== 'ASSESSING') {
      throw new AppError(409, 'ALREADY_SUBMITTED', 'Matrícula já encerrada.');
    }

    const done = await this.allLessonsDone(enrollment.id, enrollment.trailId);
    if (!done) {
      throw new AppError(403, 'LESSONS_INCOMPLETE', 'Conclua todas as aulas antes de iniciar a prova.');
    }

    const secret = process.env.VARIANT_SECRET ?? '';
    if (secret.length === 0) {
      throw new Error('VARIANT_SECRET não definida');
    }

    const questions = await this.loadReviewedQuestions(enrollment.trailId);
    const id = randomUUID();
    const seed = deriveVariantSeed(secret, id);
    // Valida antes da transação que o banco tem questões suficientes para montar a variante.
    const response = this.buildStartResponse(id, seed, questions);

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.assessment.create({
          data: {
            id,
            enrollmentId: enrollment.id,
            type: 'EXAM',
            status: 'IN_PROGRESS',
            seed: String(seed),
            maxScore: STAGE_MAX.exam,
            rubricVersion: 'exam.v1',
            aiModel: 'none',
          },
        });
        if (enrollment.status === 'IN_PROGRESS') {
          assertTransition('enrollment', enrollment.status, 'ASSESSING');
          await tx.enrollment.update({
            where: { id: enrollment.id },
            data: { status: 'ASSESSING' },
          });
        }
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      const concurrent = await this.prisma.assessment.findUniqueOrThrow({
        where: { enrollmentId_type: { enrollmentId: enrollment.id, type: 'EXAM' } },
        select: { id: true, status: true, seed: true },
      });
      return this.resolveExistingExam(enrollment.trailId, concurrent, questions);
    }

    return response;
  }

  private async resolveExistingExam(
    trailId: string,
    assessment: { id: string; status: string; seed: string | null },
    preloaded?: ReviewedQuestion[],
  ): Promise<ExamStartResponse> {
    if (assessment.status === 'COMPLETED') {
      throw new AppError(409, 'ALREADY_SUBMITTED', 'Prova já enviada.');
    }
    if (assessment.seed === null) {
      throw new AppError(500, 'INTERNAL', 'Avaliação sem seed registrada.');
    }
    const seed = Number(assessment.seed);
    const questions = preloaded ?? (await this.loadReviewedQuestions(trailId));
    return this.buildStartResponse(assessment.id, seed, questions);
  }

  private async allLessonsDone(enrollmentId: string, trailId: string): Promise<boolean> {
    const lessons = await this.prisma.lesson.findMany({
      where: { module: { trailId } },
      select: { id: true },
    });
    if (lessons.length === 0) return false;

    const [progress, checks] = await Promise.all([
      this.prisma.lessonProgress.findMany({
        where: { enrollmentId, completedAt: { not: null } },
        select: { lessonId: true },
      }),
      this.prisma.comprehensionCheck.findMany({
        where: { enrollmentId, status: 'DONE' },
        select: { lessonId: true },
      }),
    ]);

    const completedSet = new Set(progress.map((p) => p.lessonId));
    const checkedSet = new Set(checks.map((c) => c.lessonId));
    return lessons.every((l) => completedSet.has(l.id) && checkedSet.has(l.id));
  }

  private async loadReviewedQuestions(trailId: string): Promise<ReviewedQuestion[]> {
    const rows = await this.prisma.question.findMany({
      where: { trailId, reviewed: true },
      select: { id: true, difficulty: true, statement: true, options: true, answer: true },
    });
    return rows.map((q) => ({
      id: q.id,
      difficulty: q.difficulty,
      statement: q.statement,
      options: parseOptions(q.options, q.id),
      answer: q.answer,
    }));
  }

  private buildStartResponse(
    assessmentId: string,
    seed: number,
    questions: ReviewedQuestion[],
  ): ExamStartResponse {
    const pool: ExamPoolItem[] = questions.map((q) => ({
      id: q.id,
      difficulty: q.difficulty,
      optionCount: q.options.length,
    }));
    const variant = buildExamVariant(seed, pool);
    const byId = new Map(questions.map((q) => [q.id, q]));

    return {
      assessmentId,
      questions: variant.map((item) => {
        const q = byId.get(item.questionId)!;
        return {
          questionId: q.id,
          statement: q.statement,
          options: item.optionOrder.map((origIdx) => q.options[origIdx]!),
        };
      }),
    };
  }
}
