import { Inject, Injectable, Logger } from '@nestjs/common';
import type { JobName } from '@cp/shared/queues';
import { parseGithubUrl } from '@cp/shared/repo';
import { assertTransition } from '@cp/shared/transitions';
import { AppError } from '../common/errors';
import { AiQueueService } from '../common/queues.module';
import { Prisma, type EnrollmentStatus } from '@prisma/client';
import { PrismaClient } from '../prisma/prisma';
import { GithubClient, GithubError } from './github.client';

const PRACTICAL_MAX_SCORE = 30;
/** Envios do desafio prático (primeiro + reenvios + retries) por usuário a cada 24 h; cada um gera uma chamada paga de IA. */
export const PRACTICAL_DAILY_LIMIT = 5;
const DAY_MS = 24 * 3_600_000;

/** Job a reenfileirar no retry, por tipo. A prova (EXAM) é corrigida na hora, sem IA: nunca fica em FAILED_AI. */
const RETRY_JOB: Partial<Record<string, JobName>> = {
  PRACTICAL: 'practical.review',
  INTERVIEW: 'interview.advance',
};

const notFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Recurso não encontrado.');
const queueDown = (): AppError =>
  new AppError(503, 'QUEUE_UNAVAILABLE', 'Não foi possível iniciar a correção agora. Tente novamente em instantes.');

const ACTIVE_ENROLLMENT: EnrollmentStatus[] = ['IN_PROGRESS', 'ASSESSING'];

@Injectable()
export class PracticalService {
  private readonly logger = new Logger(PracticalService.name);

  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Inject(GithubClient) private readonly github: GithubClient,
    @Inject(AiQueueService) private readonly queue: AiQueueService,
  ) {}

  async submit(userId: string, repoUrl: string): Promise<{ assessmentId: string }> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { userId, status: { in: ACTIVE_ENROLLMENT } },
      select: {
        id: true,
        assessments: { where: { type: { in: ['EXAM', 'PRACTICAL'] } }, select: { id: true, type: true, status: true } },
      },
    });
    if (!enrollment) throw new AppError(404, 'ENROLLMENT_NOT_FOUND', 'Matrícula não encontrada.');
    if (!enrollment.assessments.some((a) => a.type === 'EXAM' && a.status === 'COMPLETED')) {
      throw new AppError(409, 'EXAM_PENDING', 'Conclua a prova antes de enviar o desafio prático.');
    }
    // Já existe prático: só um que falhou na correção (FAILED_AI) aceita novo envio (ADR 0022).
    const existing = enrollment.assessments.find((a) => a.type === 'PRACTICAL');
    if (existing && existing.status !== 'FAILED_AI') throw alreadySubmitted();

    await this.assertUnderDailyLimit(userId);

    const parsed = parseGithubUrl(repoUrl);
    const invalid = (): AppError =>
      new AppError(422, 'REPO_INVALID', 'Use a URL de um repositório público: https://github.com/{usuário}/{repositório}.');
    if (!parsed) throw invalid();
    let head;
    try {
      head = await this.github.headCommit(parsed);
    } catch (e) {
      throw githubDown(e, this.logger);
    }
    if (!head) throw invalid();

    const cleanUrl = `https://github.com/${parsed.owner}/${parsed.repo}`;
    if (existing) {
      await this.resubmit(userId, existing.id, cleanUrl, head.sha);
      await this.enqueueOrFail(existing.id, 'practical.review');
      return { assessmentId: existing.id };
    }

    let assessment;
    try {
      // uma só escrita aninhada = uma transação; a unicidade (enrollmentId, type) vem do banco
      assessment = await this.prisma.assessment.create({
        data: {
          enrollmentId: enrollment.id,
          type: 'PRACTICAL',
          status: 'AWAITING_AI',
          maxScore: PRACTICAL_MAX_SCORE,
          practicalAttempts: { create: { userId } },
          practicalSubmission: {
            create: {
              repoUrl: cleanUrl,
              commitSha: head.sha,
              testResults: { status: 'skipped' },
            },
          },
        },
        select: { id: true },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw alreadySubmitted();
      throw e;
    }
    await this.enqueueOrFail(assessment.id, 'practical.review');
    return { assessmentId: assessment.id };
  }

  /** Reaproveita o Assessment em FAILED_AI: nova URL/commit, resultados antigos limpos e volta a AWAITING_AI. */
  private async resubmit(userId: string, assessmentId: string, repoUrl: string, commitSha: string): Promise<void> {
    assertTransition('assessment', 'FAILED_AI', 'AWAITING_AI');
    await this.prisma.$transaction(async (tx) => {
      // condicional ao status: dois reenvios simultâneos, só um passa
      const { count } = await tx.assessment.updateMany({
        where: { id: assessmentId, status: 'FAILED_AI' },
        data: { status: 'AWAITING_AI' },
      });
      if (count === 0) throw alreadySubmitted();
      await tx.practicalSubmission.update({
        where: { assessmentId },
        data: { repoUrl, commitSha, testResults: { status: 'skipped' }, aiReview: Prisma.DbNull, codeSnapshot: Prisma.DbNull },
      });
      await tx.practicalAttempt.create({ data: { userId, assessmentId } });
    });
  }

  async retry(userId: string, assessmentId: string): Promise<{ assessmentId: string }> {
    const a = await this.owned(userId, assessmentId, true);
    const job = RETRY_JOB[a.type];
    if (a.status !== 'FAILED_AI' || !job) {
      throw new AppError(409, 'NOT_RETRYABLE', 'Só é possível tentar de novo uma avaliação que falhou na correção.');
    }
    const isPractical = a.type === 'PRACTICAL';
    if (isPractical) await this.assertUnderDailyLimit(userId);
    assertTransition('assessment', 'FAILED_AI', 'AWAITING_AI');
    // condicional: duas chamadas simultâneas enfileiram uma vez só
    const changed = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.assessment.updateMany({
        where: { id: a.id, status: 'FAILED_AI' },
        data: { status: 'AWAITING_AI' },
      });
      if (count > 0 && isPractical) await tx.practicalAttempt.create({ data: { userId, assessmentId: a.id } });
      return count;
    });
    if (changed === 0) {
      throw new AppError(409, 'NOT_RETRYABLE', 'Só é possível tentar de novo uma avaliação que falhou na correção.');
    }
    await this.enqueueOrFail(a.id, job);
    return { assessmentId: a.id };
  }

  /** Teto por usuário, contado no banco (o throttle por IP é por processo e na memória). */
  private async assertUnderDailyLimit(userId: string): Promise<void> {
    const used = await this.prisma.practicalAttempt.count({
      where: { userId, createdAt: { gt: new Date(Date.now() - DAY_MS) } },
    });
    if (used >= PRACTICAL_DAILY_LIMIT) {
      throw new AppError(429, 'DAILY_LIMIT', 'Você chegou ao limite de envios do desafio de hoje. Tente de novo amanhã.');
    }
  }

  /** Avaliação do próprio aluno; de outro aluno ou inexistente → 404 (sem revelar qual). */
  private async owned(userId: string, id: string, activeOnly = false) {
    const a = await this.prisma.assessment.findFirst({
      // activeOnly (retry): matrícula encerrada (ex.: REVOKED) não pode reabrir avaliação
      where: { id, enrollment: { userId, ...(activeOnly ? { status: { in: ACTIVE_ENROLLMENT } } : {}) } },
      select: {
        id: true,
        type: true,
        status: true,
        score: true,
        maxScore: true,
        practicalSubmission: { select: { aiReview: true } },
      },
    });
    if (!a) throw notFound();
    return a;
  }

  /** Se a fila cair, o aluno não pode ficar preso em AWAITING_AI: volta para FAILED_AI e pode tentar de novo. */
  private async enqueueOrFail(assessmentId: string, job: JobName): Promise<void> {
    try {
      await this.queue.enqueue(job, { assessmentId });
    } catch {
      assertTransition('assessment', 'AWAITING_AI', 'FAILED_AI');
      await this.prisma.assessment.updateMany({
        where: { id: assessmentId, status: 'AWAITING_AI' },
        data: { status: 'FAILED_AI' },
      });
      this.logger.error(`falha ao enfileirar ${job}`);
      throw queueDown();
    }
  }
}

const alreadySubmitted = (): AppError =>
  new AppError(409, 'PRACTICAL_ALREADY_SUBMITTED', 'Você já enviou o desafio prático.');

function githubDown(e: unknown, logger: Logger): AppError {
  // GithubError.message nunca traz token nem corpo; qualquer outro erro vira o mesmo 502
  logger.warn(e instanceof GithubError ? e.message : 'erro inesperado ao consultar o GitHub');
  return new AppError(502, 'GITHUB_UNAVAILABLE', 'Não foi possível consultar o GitHub agora. Tente novamente em instantes.');
}
