import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import {
  comprehensionAcceptedSchema,
  comprehensionViewSchema,
  lessonProgressResultSchema,
  lessonViewSchema,
  type ComprehensionSubmitInput,
  type ComprehensionView,
  type LessonProgressInput,
  type LessonView,
} from '@cp/shared/dto/enrollment';
import { lessonSection } from '@cp/shared/content';
import { youtubeId } from '@cp/shared/youtube';
import { trailSlugSchema } from '@cp/shared/public-code';
import { assertTransition } from '@cp/shared/transitions';
import { AiQueueService } from '../common/queues.module';
import { ACTIVE_LESSON, ACTIVE_LESSON_IN_MODULE, ACTIVE_MODULE } from '../common/active-content';
import { AppError } from '../common/errors';
import { ContentService } from '../content/content.service';
import {
  ACTIVE_STATUSES,
  buildModuleStates,
  indexChecks,
  isWritableStatus,
  WRITABLE_STATUSES,
} from '../enrollments/module-states';
import { computeModuleUnlocks } from '../enrollments/unlock';
import { Prisma } from '@prisma/client';
import { PrismaClient } from '../prisma/prisma';
import { comprehensionJobId, expireStalePendingChecks } from './pending-checks';
import { stripSection } from '../trails/strip-section';

const EXPLAIN_SECTION = 'Explique com suas palavras';
const SUMMARY_SECTION = 'Resumo para a IA';
/** Vídeo conta como assistido a partir de 80% da duração. */
const WATCHED_NUM = 8;
const WATCHED_DEN = 10;

/** Teto de checagens por usuário (todas as matrículas) nas últimas 24 h: cada envio custa uma chamada de IA. */
export const DAILY_CHECK_LIMIT = 30;
const DAY_MS = 24 * 3_600_000;
const idSchema = z.uuid();

const notFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Recurso não encontrado.');
const finalized = (): AppError =>
  new AppError(409, 'ENROLLMENT_FINALIZED', 'Sua matrícula já foi finalizada: o acompanhamento não muda mais.');

/** Aula e matrícula ativa do aluno, já com o módulo conferido (travado → 403). */
interface LessonAccess {
  enrollmentId: string;
  lesson: {
    id: string;
    key: string;
    title: string;
    type: 'VIDEO' | 'TEXT';
    contentUrl: string | null;
    durationSec: number;
    module: { id: string; title: string; trail: { id: string; slug: string } };
  };
}

@Injectable()
export class LessonsService {
  private readonly logger = new Logger('lessons');

  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Inject(ContentService) private readonly content: ContentService,
    @Inject(AiQueueService) private readonly queue: AiQueueService,
  ) {}

  /**
   * Posse e travamento. Aula inexistente ou de trilha sem matrícula ativa do aluno → 404
   * (não revela se a aula existe). Módulo ainda travado → 403 MODULE_LOCKED. Em `write`, matrícula
   * já finalizada (APPROVED/CERTIFIED) → 409 ENROLLMENT_FINALIZED: o acompanhamento fica congelado.
   */
  private async access(userId: string, lessonId: string, mode: 'read' | 'write'): Promise<LessonAccess> {
    // Id fora do formato responde igual a um inexistente: não revela o formato.
    if (!idSchema.safeParse(lessonId).success) throw notFound();
    // Aula arquivada (saiu do trail.json, ADR 0023) responde 404 como uma inexistente.
    const lesson = await this.prisma.lesson.findFirst({
      where: { id: lessonId, ...ACTIVE_LESSON },
      select: {
        id: true,
        key: true,
        title: true,
        type: true,
        contentUrl: true,
        durationSec: true,
        module: { select: { id: true, title: true, trail: { select: { id: true, slug: true } } } },
      },
    });
    if (!lesson) throw notFound();
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { userId, trailId: lesson.module.trail.id, status: { in: [...ACTIVE_STATUSES] } },
      select: {
        id: true,
        status: true,
        lessonProgress: { select: { lessonId: true, completedAt: true } },
        comprehensionChecks: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { lessonId: true, status: true, aiLevel: true },
        },
      },
    });
    if (!enrollment) throw notFound();
    if (mode === 'write' && !isWritableStatus(enrollment.status)) throw finalized();

    const modules = await this.prisma.module.findMany({
      where: { trailId: lesson.module.trail.id, ...ACTIVE_MODULE },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        unlockRequiresModuleId: true,
        unlockMinScore: true,
        lessons: { where: ACTIVE_LESSON_IN_MODULE, orderBy: { position: 'asc' }, select: { id: true } },
      },
    });
    const completedAt = new Map(enrollment.lessonProgress.map((p) => [p.lessonId, p.completedAt]));
    const { latestDone } = indexChecks(enrollment.comprehensionChecks);
    const unlocks = computeModuleUnlocks(buildModuleStates(modules, completedAt, latestDone));
    if (!unlocks.get(lesson.module.id)) {
      throw new AppError(403, 'MODULE_LOCKED', 'Este módulo ainda está bloqueado.');
    }
    return { enrollmentId: enrollment.id, lesson };
  }

  async getLesson(userId: string, lessonId: string, withVideo = false): Promise<LessonView> {
    const { enrollmentId, lesson } = await this.access(userId, lessonId, 'read');
    const content = this.contentOf(lesson);
    if (content === undefined) throw notFound();
    const { markdown } = content;

    const [progress, check] = await Promise.all([
      this.prisma.lessonProgress.findUnique({
        where: { enrollmentId_lessonId: { enrollmentId, lessonId: lesson.id } },
        select: { watchedSeconds: true, completedAt: true },
      }),
      this.prisma.comprehensionCheck.findFirst({
        where: { enrollmentId, lessonId: lesson.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, status: true, aiLevel: true, aiFeedback: true },
      }),
    ]);

    return lessonViewSchema.parse({
      id: lesson.id,
      title: lesson.title,
      type: lesson.type,
      durationSec: lesson.durationSec,
      contentUrl: lesson.contentUrl,
      // O resumo para a IA e a seção de explicação nunca vão ao navegador como texto da aula.
      markdown: stripSection(stripSection(markdown, SUMMARY_SECTION), EXPLAIN_SECTION),
      explainPrompt: lessonSection(markdown, EXPLAIN_SECTION),
      module: { id: lesson.module.id, title: lesson.module.title },
      progress: {
        watchedSeconds: progress?.watchedSeconds ?? 0,
        completed: progress?.completedAt != null,
      },
      comprehension: check
        ? { checkId: check.id, status: check.status, aiLevel: check.aiLevel, aiFeedback: check.aiFeedback }
        : null,
      // Sem opt-in a chave nem existe: o JSON é o mesmo de antes da P37 (ADR 0030).
      ...(withVideo ? { video: content.video } : {}),
    });
  }

  /**
   * `SELECT ... FOR SHARE` na matrícula: espera o `FOR UPDATE` do finalize (ADR 0019) e, já com a
   * trava, relê o status. Finalizada nesse meio-tempo → 409, sem gravar. Vários FOR SHARE convivem.
   */
  private async lockEnrollmentForWrite(
    tx: Pick<PrismaClient, '$queryRaw'>,
    enrollmentId: string,
  ): Promise<void> {
    const rows = await tx.$queryRaw<{ status: string }[]>`
      SELECT status::text AS status FROM "Enrollment" WHERE id = ${enrollmentId} FOR SHARE`;
    const status = rows[0]?.status;
    if (status === undefined || !isWritableStatus(status)) throw finalized();
  }

  async saveProgress(
    userId: string,
    lessonId: string,
    input: LessonProgressInput,
  ): Promise<{ completed: boolean }> {
    const { enrollmentId, lesson } = await this.access(userId, lessonId, 'write');
    const where = { enrollmentId, lessonId: lesson.id };
    // As escritas que mudam a nota repetem a trava de status e correm sob FOR SHARE na matrícula
    // (issue #35): o filtro por status sozinho é um SELECT comum e não espera o FOR UPDATE do finalize.
    // O insert só cria a linha zerada, sem efeito na nota.
    const writable = { enrollment: { status: { in: [...WRITABLE_STATUSES] } } };
    // O servidor não confia no cliente: nunca passa da duração da aula.
    const watched =
      input.watchedSeconds === undefined ? 0 : Math.min(input.watchedSeconds, lesson.durationSec);

    // Escrita atômica: cria a linha se faltar, depois só sobe o valor (nunca desce) e só marca
    // a conclusão uma vez. Envios concorrentes não perdem progresso nem apagam completedAt.
    // INSERT ... ON CONFLICT DO NOTHING: o upsert do Prisma com `update: {}` faz SELECT e depois
    // INSERT, e dois primeiros envios simultâneos batiam na PK (500).
    await this.prisma.lessonProgress.createMany({
      data: [{ ...where, watchedSeconds: 0 }],
      skipDuplicates: true,
    });
    if (watched > 0) {
      await this.prisma.$transaction(async (tx) => {
        await this.lockEnrollmentForWrite(tx, enrollmentId);
        await tx.lessonProgress.updateMany({
          where: { ...where, ...writable, watchedSeconds: { lt: watched } },
          data: { watchedSeconds: watched },
        });
      });
    }

    const row = await this.prisma.lessonProgress.findUniqueOrThrow({
      where: { enrollmentId_lessonId: where },
      select: { watchedSeconds: true, completedAt: true },
    });
    const done =
      lesson.type === 'VIDEO'
        ? row.watchedSeconds * WATCHED_DEN >= lesson.durationSec * WATCHED_NUM
        : input.completed === true;
    if (done && row.completedAt === null) {
      await this.prisma.$transaction(async (tx) => {
        await this.lockEnrollmentForWrite(tx, enrollmentId);
        await tx.lessonProgress.updateMany({
          where: { ...where, ...writable, completedAt: null },
          data: { completedAt: new Date() },
        });
      });
    }
    return lessonProgressResultSchema.parse({ completed: done || row.completedAt !== null });
  }

  async submitComprehension(
    userId: string,
    lessonId: string,
    input: ComprehensionSubmitInput,
  ): Promise<{ checkId: string }> {
    const { enrollmentId, lesson } = await this.access(userId, lessonId, 'write');
    const progress = await this.prisma.lessonProgress.findUnique({
      where: { enrollmentId_lessonId: { enrollmentId, lessonId: lesson.id } },
      select: { completedAt: true },
    });
    if (!progress?.completedAt) {
      throw new AppError(409, 'LESSON_NOT_COMPLETED', 'Conclua a aula antes de enviar a sua explicação.');
    }

    // Teto diário por usuário, contado no banco (o throttle por IP é por processo e na memória).
    const usedToday = await this.prisma.comprehensionCheck.count({
      where: { enrollment: { userId }, createdAt: { gt: new Date(Date.now() - DAY_MS) } },
    });
    if (usedToday >= DAILY_CHECK_LIMIT) {
      throw new AppError(
        429,
        'DAILY_LIMIT',
        `Você atingiu o limite diário de ${DAILY_CHECK_LIMIT} avaliações de explicação. Tente de novo amanhã.`,
      );
    }

    // Faxina: PENDING velho (worker morto) sai da frente e vira FAILED_AI, sem nota.
    await expireStalePendingChecks(this.prisma, { enrollmentId, lessonId: lesson.id });

    // Um check PENDING por aula: o índice único parcial `one_pending_check` decide a corrida
    // (P2002 → 409). Cada envio é uma tentativa nova; a mais recente é a que vale (mesma regra do overview).
    let check: { id: string };
    try {
      check = await this.prisma.comprehensionCheck.create({
        data: { enrollmentId, lessonId: lesson.id, mode: 'TEXT', responseText: input.responseText },
        select: { id: true },
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new AppError(409, 'CHECK_PENDING', 'Sua explicação anterior ainda está sendo avaliada.');
      }
      throw err;
    }
    try {
      await this.queue.enqueue('comprehension.evaluate', { checkId: check.id }, { jobId: comprehensionJobId(check.id) });
    } catch (err) {
      // Só o motivo técnico no log: nunca o texto do aluno.
      this.logger.error(`falha ao enfileirar comprehension.evaluate: ${err instanceof Error ? err.message : 'erro desconhecido'}`);
      // Sem fila ninguém avaliaria o check: não deixa preso em PENDING.
      assertTransition('check', 'PENDING', 'FAILED_AI');
      await this.prisma.comprehensionCheck.updateMany({
        where: { id: check.id, status: 'PENDING' },
        data: { status: 'FAILED_AI' },
      });
      throw new AppError(503, 'QUEUE_UNAVAILABLE', 'Não foi possível enviar agora. Tente novamente em instantes.');
    }
    return comprehensionAcceptedSchema.parse({ checkId: check.id });
  }

  async getCheck(userId: string, checkId: string): Promise<ComprehensionView> {
    if (!idSchema.safeParse(checkId).success) throw notFound();
    const check = await this.prisma.comprehensionCheck.findFirst({
      where: { id: checkId, enrollment: { userId } },
      select: { status: true, aiLevel: true, aiFeedback: true },
    });
    if (!check) throw notFound();
    return comprehensionViewSchema.parse(check);
  }

  /**
   * Markdown da aula e vídeo de apoio em `content/`, procurados pela chave do manifesto
   * (`<trilha>:<chave>` no banco). A trilha é lida uma vez só. `video` só vem quando o manifesto
   * declara o vídeo, o guia existe e a URL é do YouTube; senão `null` (a aula não depende dele).
   */
  private contentOf(
    lesson: LessonAccess['lesson'],
  ): { markdown: string; video: LessonView['video'] } | undefined {
    const slug = trailSlugSchema.safeParse(lesson.module.trail.slug);
    if (!slug.success) return undefined;
    const prefix = `${slug.data}:`;
    if (!lesson.key.startsWith(prefix)) return undefined;
    const key = lesson.key.slice(prefix.length);
    const trail = this.content.loadTrail(slug.data);
    const markdown = trail.lessons[key];
    if (markdown === undefined) return undefined;
    const meta = trail.manifest.modules.flatMap((m) => m.lessons).find((l) => l.key === key)?.video;
    const guide = trail.videoGuides[key];
    const id = meta ? youtubeId(meta.url) : null;
    const video =
      meta && guide !== undefined && id !== null
        ? { youtubeId: id, title: meta.title, channel: meta.channel, durationSec: meta.durationSec, guide }
        : null;
    return { markdown, video };
  }
}
