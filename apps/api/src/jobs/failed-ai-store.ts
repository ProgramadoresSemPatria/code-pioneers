import type { PrismaClient } from '../prisma/prisma';
import type { FailedAiStore } from './queues';

/** `FailedAiStore` sobre o Prisma: lê e grava só o status (as transições são validadas em `markFailedAi`). */
export function createPrismaFailedAiStore(prisma: PrismaClient): FailedAiStore {
  return {
    getCheckStatus: async (id) =>
      (await prisma.comprehensionCheck.findUnique({ where: { id }, select: { status: true } }))?.status ?? null,
    // `where status = expected`: se o registro mudou no meio (ex.: já ficou DONE), não sobrescreve.
    setCheckStatus: async (id, status, expected) => {
      await prisma.comprehensionCheck.updateMany({ where: { id, status: expected }, data: { status } });
    },
    getAssessmentStatus: async (id) =>
      (await prisma.assessment.findUnique({ where: { id }, select: { status: true } }))?.status ?? null,
    setAssessmentStatus: async (id, status, expected) => {
      await prisma.assessment.updateMany({ where: { id, status: expected }, data: { status } });
    },
  };
}
