import { randomUUID } from 'node:crypto';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  assessmentViewSchema,
  examStartResponseSchema,
  type AssessmentView,
  type ExamStartResponse,
  type ExamSubmitInput,
  type ExamSubmitResult,
} from '@cp/shared/dto/assessment';
import { buildExamVariant, type Difficulty, type ExamPoolItem } from '@cp/shared/exam-variant';
import { STAGE_MAX, scoreExam } from '@cp/shared/score';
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

function parseOptions(raw: Prisma.JsonValue): string[] {
  if (
    !Array.isArray(raw) ||
    raw.length !== 4 ||
    !raw.every((x): x is string => typeof x === 'string')
  ) {
    throw new Error('Alternativas inválidas na questão.');
  }
  return raw;
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === 'P2002';
}

@Injectable()
export class ExamService implements OnModuleInit {
  private variantSecret = '';

  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  onModuleInit(): void {
    const secret = process.env.VARIANT_SECRET ?? '';
    if (secret.length === 0) {
      throw new Error('VARIANT_SECRET não definida');
    }
    this.variantSecret = secret;
  }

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

    const secret = this.variantSecret || (process.env.VARIANT_SECRET ?? '');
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

  async submitExam(
    userId: string,
    assessmentId: string,
    input: ExamSubmitInput,
  ): Promise<ExamSubmitResult> {
    const assessment = await this.prisma.assessment.findFirst({
      where: { id: assessmentId, type: 'EXAM', enrollment: { userId } },
      select: {
        id: true,
        status: true,
        seed: true,
        enrollment: { select: { trailId: true, status: true } },
      },
    });
    if (!assessment) {
      throw new AppError(404, 'NOT_FOUND', 'Avaliação não encontrada.');
    }
    if (assessment.status === 'COMPLETED') {
      throw new AppError(409, 'ALREADY_SUBMITTED', 'Prova já enviada.');
    }
    if (assessment.enrollment.status !== 'ASSESSING') {
      throw new AppError(409, 'ENROLLMENT_NOT_ASSESSING', 'A matrícula não está em avaliação.');
    }
    assertTransition('assessment', assessment.status, 'COMPLETED');

    if (assessment.seed === null) {
      throw new AppError(500, 'INTERNAL', 'Avaliação sem seed registrada.');
    }

    const seed = Number(assessment.seed);
    const questions = await this.loadReviewedQuestions(assessment.enrollment.trailId);
    const pool: ExamPoolItem[] = questions.map((q) => ({
      id: q.id,
      difficulty: q.difficulty,
      optionCount: q.options.length,
    }));
    const variant = buildExamVariant(seed, pool);
    if (input.answers.length !== variant.length) {
      throw new AppError(
        422,
        'UNPROCESSABLE',
        `A prova exige exatamente ${variant.length} respostas.`,
      );
    }
    const questionById = new Map(questions.map((q) => [q.id, q]));
    const variantByQuestionId = new Map(variant.map((item) => [item.questionId, item]));

    const rows: Prisma.AssessmentAnswerCreateManyInput[] = [];
    for (const ans of input.answers) {
      const variantItem = variantByQuestionId.get(ans.questionId);
      if (!variantItem) {
        throw new AppError(422, 'UNPROCESSABLE', 'Questão não pertence à variante desta prova.');
      }
      const originalIndex = variantItem.optionOrder[ans.optionIndex];
      if (originalIndex === undefined) {
        throw new AppError(422, 'UNPROCESSABLE', 'Índice de alternativa inválido.');
      }
      const question = questionById.get(ans.questionId)!;
      rows.push({
        assessmentId: assessment.id,
        questionId: ans.questionId,
        response: originalIndex,
        isCorrect: originalIndex === question.answer,
        timeSpentMs: ans.timeSpentMs,
      });
    }

    const correct = rows.filter((r) => r.isCorrect).length;
    const total = variant.length;
    const score = scoreExam(correct, total);

    await this.prisma.$transaction(async (tx) => {
      // Trava atômica contra duplo submit concorrente (Foco 4).
      const updated = await tx.assessment.updateMany({
        where: { id: assessment.id, status: 'IN_PROGRESS' },
        data: { status: 'COMPLETED', score, finishedAt: new Date() },
      });
      if (updated.count === 0) {
        throw new AppError(409, 'ALREADY_SUBMITTED', 'Prova já enviada.');
      }
      await tx.assessmentAnswer.createMany({ data: rows });
    });

    return { score, correct, total };
  }

  async getAssessmentView(userId: string, assessmentId: string): Promise<AssessmentView> {
    const assessment = await this.prisma.assessment.findFirst({
      where: { id: assessmentId, enrollment: { userId } },
      select: {
        id: true,
        type: true,
        status: true,
        score: true,
        maxScore: true,
        practicalSubmission: { select: { aiReview: true } },
        interviewTurns: {
          orderBy: { turnNo: 'asc' },
          select: { turnNo: true, speaker: true, text: true },
        },
      },
    });
    if (!assessment) {
      throw new AppError(404, 'NOT_FOUND', 'Avaliação não encontrada.');
    }

    const base: Record<string, unknown> = {
      id: assessment.id,
      type: assessment.type,
      status: assessment.status,
      score: assessment.score,
      maxScore: assessment.maxScore,
    };

    if (assessment.type === 'PRACTICAL' && assessment.practicalSubmission?.aiReview) {
      const raw = assessment.practicalSubmission.aiReview as Record<string, unknown>;
      // Remove decisionPoints e normaliza comments caso venha como string única (ex.: factories).
      const comments = typeof raw.comments === 'string' ? [raw.comments] : raw.comments;
      base.review = {
        rubric: raw.rubric,
        comments,
        skills: raw.skills,
      };
    }

    if (assessment.type === 'INTERVIEW') {
      base.turns = assessment.interviewTurns.map((t) => ({
        turnNo: t.turnNo,
        speaker: t.speaker,
        text: t.text,
      }));
    }

    return assessmentViewSchema.parse(base);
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
      options: parseOptions(q.options),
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

    return examStartResponseSchema.parse({
      assessmentId,
      questions: variant.map((item) => {
        const q = byId.get(item.questionId)!;
        return {
          questionId: q.id,
          statement: q.statement,
          options: item.optionOrder.map((origIdx) => q.options[origIdx]!),
        };
      }),
    });
  }
}
