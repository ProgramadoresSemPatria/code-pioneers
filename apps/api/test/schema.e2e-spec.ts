import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createEnrollment,
  createUser,
  disconnectTestPrisma,
  resetDb,
} from './factories';

describe('schema: índice parcial one_active_enrollment', () => {
  beforeEach(async () => {
    await resetDb();
  });

  afterAll(async () => {
    await disconnectTestPrisma();
  });

  it.each(['IN_PROGRESS', 'ASSESSING', 'APPROVED', 'CERTIFIED'] as const)(
    'segunda matrícula ativa quando já existe matrícula %s falha com P2002',
    async (activeStatus) => {
      const user = await createUser();
      await createEnrollment({
        userId: user.id,
        trail: 'full-stack-engineer',
        status: activeStatus,
      });

      await expect(
        createEnrollment({
          userId: user.id,
          trail: 'ai-engineer',
          status: 'IN_PROGRESS',
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
    },
  );

  it('matrícula FAILED não bloqueia uma nova matrícula ativa', async () => {
    const user = await createUser();
    const failed = await createEnrollment({
      userId: user.id,
      trail: 'full-stack-engineer',
      status: 'FAILED',
    });

    const next = await createEnrollment({
      userId: user.id,
      trail: 'ai-engineer',
      status: 'IN_PROGRESS',
    });

    expect(failed.status).toBe('FAILED');
    expect(next.status).toBe('IN_PROGRESS');
    expect(next.userId).toBe(user.id);
  });
});
