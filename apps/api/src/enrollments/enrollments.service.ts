import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  enrollmentCreatedSchema,
  enrollmentOverviewSchema,
  type EnrollmentCreated,
  type EnrollmentOverview,
} from '@cp/shared/dto/enrollment';
import type { TrailSlug } from '@cp/shared/public-code';
import { AppError } from '../common/errors';
import { PrismaClient } from '../prisma/prisma';
import { allLessonsDone, computeModuleUnlocks, type ModuleState } from './unlock';

const ACTIVE_STATUSES = ['IN_PROGRESS', 'ASSESSING', 'APPROVED', 'CERTIFIED'] as const;

/** P2002 só vira 409 quando o alvo é o índice parcial `one_active_enrollment` (ou a coluna `userId`). */
function isActiveEnrollmentConflict(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') return false;
  const meta = err.meta as
    | { target?: unknown; driverAdapterError?: { cause?: { constraint?: { index?: string; fields?: string[] } } } }
    | undefined;
  const constraint = meta?.driverAdapterError?.cause?.constraint;
  if (constraint?.index === 'one_active_enrollment') return true;
  if (constraint?.fields?.includes('userId')) return true;
  const target = meta?.target;
  const targets = Array.isArray(target) ? target : typeof target === 'string' ? [target] : [];
  return targets.includes('one_active_enrollment') || targets.includes('userId');
}

const EMPTY_OVERVIEW: EnrollmentOverview = {
  enrollment: null,
  modules: [],
  assessments: { exam: null, practical: null, interview: null },
  canStartExam: false,
};

@Injectable()
export class EnrollmentsService {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  async create(userId: string, trailSlug: TrailSlug): Promise<EnrollmentCreated> {
    const trail = await this.prisma.trail.findUnique({ where: { slug: trailSlug }, select: { id: true } });
    if (!trail) throw new AppError(404, 'NOT_FOUND', 'Trilha não encontrada.');
    try {
      // Criação: status padrão IN_PROGRESS, sem transição a validar. O índice parcial one_active_enrollment
      // garante a matrícula única mesmo sob concorrência.
      const e = await this.prisma.enrollment.create({
        data: { userId, trailId: trail.id },
        select: { id: true, status: true },
      });
      return enrollmentCreatedSchema.parse({ id: e.id, status: e.status });
    } catch (err) {
      if (isActiveEnrollmentConflict(err)) {
        throw new AppError(409, 'ACTIVE_ENROLLMENT', 'Você já tem uma matrícula ativa.');
      }
      throw err;
    }
  }

  async overview(userId: string): Promise<EnrollmentOverview> {
    const enrollment = await this.prisma.enrollment.findFirst({
      where: { userId, status: { in: [...ACTIVE_STATUSES] } },
      include: {
        trail: {
          select: {
            slug: true,
            name: true,
            modules: {
              orderBy: { position: 'asc' },
              select: {
                id: true,
                title: true,
                position: true,
                unlockRequiresModuleId: true,
                unlockMinScore: true,
                lessons: {
                  orderBy: { position: 'asc' },
                  select: { id: true, title: true, type: true, durationSec: true },
                },
              },
            },
          },
        },
        lessonProgress: { select: { lessonId: true, completedAt: true } },
        comprehensionChecks: {
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { lessonId: true, status: true, aiLevel: true, aiFeedback: true, createdAt: true },
        },
        assessments: { select: { id: true, type: true, status: true, score: true } },
      },
    });
    if (!enrollment) return EMPTY_OVERVIEW;

    const completedAt = new Map(enrollment.lessonProgress.map((p) => [p.lessonId, p.completedAt]));
    // comprehensionChecks já vem da mais recente para a mais antiga: a primeira de cada aula é a atual.
    const latest = new Map<string, (typeof enrollment.comprehensionChecks)[number]>();
    const latestDone = new Map<string, (typeof enrollment.comprehensionChecks)[number]>();
    for (const c of enrollment.comprehensionChecks) {
      if (!latest.has(c.lessonId)) latest.set(c.lessonId, c);
      if (c.status === 'DONE' && !latestDone.has(c.lessonId)) latestDone.set(c.lessonId, c);
    }

    const states: ModuleState[] = enrollment.trail.modules.map((m) => ({
      id: m.id,
      unlockRequiresModuleId: m.unlockRequiresModuleId,
      unlockMinScore: m.unlockMinScore,
      lessons: m.lessons.map((l) => ({
        completed: completedAt.get(l.id) != null && latestDone.has(l.id),
        aiLevel: latestDone.get(l.id)?.aiLevel ?? null,
      })),
    }));
    const unlocks = computeModuleUnlocks(states);

    const summary = (type: 'EXAM' | 'PRACTICAL' | 'INTERVIEW') => {
      const a = enrollment.assessments.find((x) => x.type === type);
      return a ? { id: a.id, status: a.status, score: a.score } : null;
    };
    const assessments = {
      exam: summary('EXAM'),
      practical: summary('PRACTICAL'),
      interview: summary('INTERVIEW'),
    };

    return enrollmentOverviewSchema.parse({
      enrollment: {
        id: enrollment.id,
        status: enrollment.status,
        trail: { slug: enrollment.trail.slug, name: enrollment.trail.name },
      },
      modules: enrollment.trail.modules.map((m, mi) => ({
        id: m.id,
        title: m.title,
        position: m.position,
        unlocked: unlocks.get(m.id) ?? false,
        lessons: m.lessons.map((l, li) => {
          const c = latest.get(l.id);
          return {
            id: l.id,
            title: l.title,
            type: l.type,
            durationSec: l.durationSec,
            completed: states[mi]!.lessons[li]!.completed,
            comprehension: c ? { status: c.status, aiLevel: c.aiLevel, aiFeedback: c.aiFeedback } : null,
          };
        }),
      })),
      assessments,
      canStartExam:
        enrollment.status === 'IN_PROGRESS' && allLessonsDone(states) && assessments.exam === null,
    });
  }
}
