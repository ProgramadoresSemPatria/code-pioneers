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
import {
  buildExamVariant,
  type Difficulty,
  type ExamPoolItem,
  type ExamVariantItem,
} from '@cp/shared/exam-variant';
import { STAGE_MAX, scoreExam } from '@cp/shared/score';
import { assertTransition } from '@cp/shared/transitions';
import { ACTIVE_LESSON } from '../common/active-content';
import { AppError } from '../common/errors';
import { PrismaClient, type Prisma } from '../prisma/prisma';
import { deriveVariantSeed } from './variant-seed';
import { variantSnapshotSchema, type VariantSnapshot } from './variant-snapshot';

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
      select: { id: true, status: true, seed: true, variantSnapshot: true },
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
    const snapshot = this.buildSnapshot(seed, questions);
    const response = this.snapshotToResponse(id, snapshot);

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.assessment.create({
          data: {
            id,
            enrollmentId: enrollment.id,
            type: 'EXAM',
            status: 'IN_PROGRESS',
            seed: String(seed),
            variantSnapshot: snapshot,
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
        select: { id: true, status: true, seed: true, variantSnapshot: true },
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
        variantSnapshot: true,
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

    // Prova com retrato (#28) corrige por ele; prova aberta antes da migration recalcula pelo pool atual.
    const snapshot = this.parseSnapshot(assessment.variantSnapshot);
    let variant: ExamVariantItem[];
    let answerById: Map<string, number>;
    if (snapshot) {
      variant = snapshot.questions.map((q) => ({ questionId: q.questionId, optionOrder: q.optionOrder }));
      answerById = new Map(snapshot.questions.map((q) => [q.questionId, q.answer]));
    } else {
      if (assessment.seed === null) {
        throw new AppError(500, 'INTERNAL', 'Avaliação sem seed registrada.');
      }
      const questions = await this.loadReviewedQuestions(assessment.enrollment.trailId);
      const pool: ExamPoolItem[] = questions.map((q) => ({
        id: q.id,
        difficulty: q.difficulty,
        optionCount: q.options.length,
      }));
      variant = buildExamVariant(Number(assessment.seed), pool);
      answerById = new Map(questions.map((q) => [q.id, q.answer]));
    }
    if (input.answers.length !== variant.length) {
      throw new AppError(
        422,
        'UNPROCESSABLE',
        `A prova exige exatamente ${variant.length} respostas.`,
      );
    }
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
      rows.push({
        assessmentId: assessment.id,
        questionId: ans.questionId,
        response: originalIndex,
        isCorrect: originalIndex === answerById.get(ans.questionId),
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
      // Remove decisionPoints do que vai ao cliente.
      base.review = {
        rubric: raw.rubric,
        comments: raw.comments,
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
    assessment: { id: string; status: string; seed: string | null; variantSnapshot: Prisma.JsonValue },
    preloaded?: ReviewedQuestion[],
  ): Promise<ExamStartResponse> {
    if (assessment.status === 'COMPLETED') {
      throw new AppError(409, 'ALREADY_SUBMITTED', 'Prova já enviada.');
    }
    const snapshot = this.parseSnapshot(assessment.variantSnapshot);
    if (snapshot) {
      return this.snapshotToResponse(assessment.id, snapshot);
    }
    // Prova aberta antes do retrato existir: recalcula pelo pool atual.
    if (assessment.seed === null) {
      throw new AppError(500, 'INTERNAL', 'Avaliação sem seed registrada.');
    }
    const seed = Number(assessment.seed);
    const questions = preloaded ?? (await this.loadReviewedQuestions(trailId));
    return this.buildStartResponse(assessment.id, seed, questions);
  }

  private parseSnapshot(raw: Prisma.JsonValue): VariantSnapshot | null {
    if (raw === null) return null;
    return variantSnapshotSchema.parse(raw);
  }

  private buildSnapshot(seed: number, questions: ReviewedQuestion[]): VariantSnapshot {
    const pool: ExamPoolItem[] = questions.map((q) => ({
      id: q.id,
      difficulty: q.difficulty,
      optionCount: q.options.length,
    }));
    const byId = new Map(questions.map((q) => [q.id, q]));
    return variantSnapshotSchema.parse({
      questions: buildExamVariant(seed, pool).map((item) => {
        const q = byId.get(item.questionId)!;
        return {
          questionId: q.id,
          statement: q.statement,
          options: q.options,
          optionOrder: item.optionOrder,
          answer: q.answer,
        };
      }),
    });
  }

  private snapshotToResponse(assessmentId: string, snapshot: VariantSnapshot): ExamStartResponse {
    return examStartResponseSchema.parse({
      assessmentId,
      questions: snapshot.questions.map((q) => ({
        questionId: q.questionId,
        statement: q.statement,
        options: q.optionOrder.map((origIdx) => q.options[origIdx]!),
      })),
    });
  }

  private async allLessonsDone(enrollmentId: string, trailId: string): Promise<boolean> {
    const lessons = await this.prisma.lesson.findMany({
      where: { ...ACTIVE_LESSON, module: { trailId, ...ACTIVE_LESSON.module } },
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
