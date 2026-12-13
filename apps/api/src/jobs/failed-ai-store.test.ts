import { describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '../prisma/prisma';
import { createPrismaFailedAiStore } from './failed-ai-store';

describe('createPrismaFailedAiStore', () => {
  it('grava o status só se o registro ainda estiver no status lido (sem sobrescrever DONE/COMPLETED)', async () => {
    const checkUpdate = vi.fn().mockResolvedValue({ count: 0 });
    const asmUpdate = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      comprehensionCheck: { updateMany: checkUpdate },
      assessment: { updateMany: asmUpdate },
    } as unknown as PrismaClient;
    const store = createPrismaFailedAiStore(prisma);
    await store.setCheckStatus('c1', 'FAILED_AI', 'PENDING');
    await store.setAssessmentStatus('a1', 'FAILED_AI', 'AWAITING_AI');
    expect(checkUpdate).toHaveBeenCalledWith({ where: { id: 'c1', status: 'PENDING' }, data: { status: 'FAILED_AI' } });
    expect(asmUpdate).toHaveBeenCalledWith({
      where: { id: 'a1', status: 'AWAITING_AI' },
      data: { status: 'FAILED_AI' },
    });
  });
});
