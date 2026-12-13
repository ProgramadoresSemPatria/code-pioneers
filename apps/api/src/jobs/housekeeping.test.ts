import { describe, expect, it, vi } from 'vitest';
import { PENDING_CHECK_WINDOW_MS } from '../lessons/pending-checks';
import {
  HOUSEKEEPING_EVERY_MS,
  LOGIN_THROTTLE_RETENTION_MS,
  PRACTICAL_ATTEMPT_RETENTION_MS,
  runHousekeeping,
} from './housekeeping';

describe('runHousekeeping', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  const queue = { getJob: vi.fn().mockResolvedValue(undefined) };
  const make = () => {
    const checkUpdate = vi.fn().mockResolvedValue({ count: 2 });
    const checkFind = vi.fn().mockResolvedValue([{ id: 'c1', createdAt: new Date(now.getTime() - 3 * 3_600_000) }]);
    const throttleDelete = vi.fn().mockResolvedValue({ count: 4 });
    const attemptDelete = vi.fn().mockResolvedValue({ count: 6 });
    const db = {
      comprehensionCheck: { updateMany: checkUpdate, findMany: checkFind },
      loginThrottle: { deleteMany: throttleDelete },
      practicalAttempt: { deleteMany: attemptDelete },
    };
    return { db, checkFind, checkUpdate, throttleDelete, attemptDelete };
  };

  it('devolve só contagens', async () => {
    const { db } = make();
    expect(await runHousekeeping(db, queue, now)).toEqual({ expiredChecks: 2, loginThrottles: 4, practicalAttempts: 6 });
  });

  it('apaga LoginThrottle sem atraso vigente e sem atividade há mais de 24 h', async () => {
    const { db, throttleDelete } = make();
    await runHousekeeping(db, queue, now);
    expect(throttleDelete).toHaveBeenCalledWith({
      where: {
        OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }],
        updatedAt: { lt: new Date(now.getTime() - LOGIN_THROTTLE_RETENTION_MS) },
      },
    });
  });

  it('apaga PracticalAttempt com mais de 48 h', async () => {
    const { db, attemptDelete } = make();
    await runHousekeeping(db, queue, now);
    expect(PRACTICAL_ATTEMPT_RETENTION_MS).toBe(48 * 3_600_000);
    expect(attemptDelete).toHaveBeenCalledWith({
      where: { createdAt: { lt: new Date(now.getTime() - PRACTICAL_ATTEMPT_RETENTION_MS) } },
    });
  });

  it('expira PENDING com a janela do submitComprehension e roda a cada 5 min', async () => {
    const { db, checkFind } = make();
    await runHousekeeping(db, queue, now);
    expect((checkFind.mock.calls[0]![0] as { where: { createdAt: unknown } }).where.createdAt).toEqual({ lte: new Date(now.getTime() - PENDING_CHECK_WINDOW_MS) });
    expect(HOUSEKEEPING_EVERY_MS).toBe(5 * 60_000);
  });
});
