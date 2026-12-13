import { Inject, Injectable, Logger } from '@nestjs/common';
import { assessmentAcceptedSchema } from '@cp/shared/dto/assessment';
import { assertTransition } from '@cp/shared/transitions';
import { Prisma, type EnrollmentStatus } from '@prisma/client';
import { AppError } from '../common/errors';
import { AiQueueService } from '../common/queues.module';
import { PrismaClient } from '../prisma/prisma';

const INTERVIEW_MAX_SCORE = 35;
const ACTIVE_ENROLLMENT: EnrollmentStatus[] = ['IN_PROGRESS', 'ASSESSING'];

@Injectable()
export class InterviewService {
  private readonly logger = new Logger(InterviewService.name);

  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Inject(AiQueueService) private readonly queue: AiQueueService,
  ) {}

  async startInterview(userId: string): Promise<{ assessmentId: string }> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { userId, status: { in: ACTIVE_ENROLLMENT } },
      select: {
        id: true,
        assessments: {
          where: { type: { in: ['PRACTICAL', 'INTERVIEW'] } },
          select: { id: true, type: true, status: true },
        },
      },
    });
    if (!enrollment) {
      throw new AppError(404, 'ENROLLMENT_NOT_FOUND', 'Matrícula não encontrada.');
    }

    const practical = enrollment.assessments.find((a) => a.type === 'PRACTICAL');
    if (!practical || practical.status !== 'COMPLETED') {
      throw new AppError(
        409,
        'PRACTICAL_PENDING',
        'Conclua o desafio prático antes de iniciar a entrevista.',
      );
    }

    const existing = enrollment.assessments.find((a) => a.type === 'INTERVIEW');
    if (existing) {
      return assessmentAcceptedSchema.parse({ assessmentId: existing.id });
    }

    let createdId: string;
    try {
      const created = await this.prisma.assessment.create({
        data: {
          enrollmentId: enrollment.id,
          type: 'INTERVIEW',
          status: 'AWAITING_AI',
          maxScore: INTERVIEW_MAX_SCORE,
        },
        select: { id: true },
      });
      createdId = created.id;
    } catch (err) {
      // Corrida de duplo clique (@@unique([enrollmentId, type])): devolve a já criada sem reenfileirar.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const raced = await this.prisma.assessment.findUniqueOrThrow({
          where: { enrollmentId_type: { enrollmentId: enrollment.id, type: 'INTERVIEW' } },
          select: { id: true },
        });
        return assessmentAcceptedSchema.parse({ assessmentId: raced.id });
      }
      throw err;
    }

    await this.enqueueOrFail(createdId);
    return assessmentAcceptedSchema.parse({ assessmentId: createdId });
  }

  private async enqueueOrFail(assessmentId: string): Promise<void> {
    try {
      await this.queue.enqueue('interview.advance', { assessmentId });
    } catch {
      assertTransition('assessment', 'AWAITING_AI', 'FAILED_AI');
      await this.prisma.assessment.updateMany({
        where: { id: assessmentId, status: 'AWAITING_AI' },
        data: { status: 'FAILED_AI' },
      });
      this.logger.error('falha ao enfileirar interview.advance');
      throw new AppError(
        503,
        'QUEUE_UNAVAILABLE',
        'Não foi possível iniciar a entrevista agora. Tente novamente em instantes.',
      );
    }
  }
}
