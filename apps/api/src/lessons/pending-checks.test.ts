import { describe, expect, it, vi } from 'vitest';
import {
  PENDING_CHECK_HARD_CAP_MS,
  PENDING_CHECK_SWEEP_LIMIT,
  PENDING_CHECK_WINDOW_MS,
  comprehensionJobId,
  expireOrphanedPendingChecks,
  expireStalePendingChecks,
} from './pending-checks';

const fakeDb = (count: number) => {
  const updateMany = vi.fn().mockResolvedValue({ count });
  return { db: { comprehensionCheck: { updateMany } }, updateMany };
};

describe('expireStalePendingChecks', () => {
  it('marca como FAILED_AI só PENDING mais velho que a janela (condicional ao status)', async () => {
    const { db, updateMany } = fakeDb(3);
    const now = new Date('2026-12-12T12:00:00Z');
    const n = await expireStalePendingChecks(db, { now });
    expect(n).toBe(3);
    expect(updateMany).toHaveBeenCalledWith({
      where: { status: 'PENDING', createdAt: { lte: new Date(now.getTime() - PENDING_CHECK_WINDOW_MS) } },
      data: { status: 'FAILED_AI' },
    });
  });

  it('com escopo, restringe à matrícula e à aula', async () => {
    const { db, updateMany } = fakeDb(0);
    await expireStalePendingChecks(db, { enrollmentId: 'e1', lessonId: 'l1' });
    expect((updateMany.mock.calls[0]![0] as { where: unknown }).where).toMatchObject({ enrollmentId: 'e1', lessonId: 'l1', status: 'PENDING' });
  });
});

describe('expireOrphanedPendingChecks (faxina global, consulta a fila)', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const MIN = 60_000;

  function setup(rows: { id: string; ageMs: number }[], jobs: Record<string, string | undefined>) {
    const findMany = vi.fn().mockResolvedValue(rows.map((r) => ({ id: r.id, createdAt: ago(r.ageMs) })));
    const updateMany = vi.fn().mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
      Promise.resolve({ count: where.id.in.length }),
    );
    const getJob = vi.fn().mockImplementation((jobId: string) => {
      const state = jobs[jobId];
      return Promise.resolve(state ? { getState: () => Promise.resolve(state) } : undefined);
    });
    return { db: { comprehensionCheck: { findMany, updateMany } }, queue: { getJob }, findMany, updateMany, getJob };
  }
  const expiredIds = (updateMany: ReturnType<typeof vi.fn>): string[] =>
    updateMany.mock.calls.length ? (updateMany.mock.calls[0]![0] as { where: { id: { in: string[] } } }).where.id.in : [];

  it.each(['waiting', 'active', 'delayed', 'prioritized'])('job %s: não expira', async (state) => {
    const { db, queue, updateMany } = setup([{ id: 'a', ageMs: 30 * MIN }], { [comprehensionJobId('a')]: state });
    expect(await expireOrphanedPendingChecks(db, queue, { now })).toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
  });

  it.each(['failed', 'completed', undefined])('job %s: expira', async (state) => {
    const { db, queue, updateMany } = setup([{ id: 'a', ageMs: 30 * MIN }], { [comprehensionJobId('a')]: state });
    expect(await expireOrphanedPendingChecks(db, queue, { now })).toBe(1);
    expect(expiredIds(updateMany)).toEqual(['a']);
  });

  it('mais de 2 h expira mesmo com o job waiting (e nem consulta a fila)', async () => {
    const { db, queue, getJob, updateMany } = setup(
      [{ id: 'old', ageMs: PENDING_CHECK_HARD_CAP_MS + MIN }, { id: 'live', ageMs: 30 * MIN }],
      { [comprehensionJobId('old')]: 'waiting', [comprehensionJobId('live')]: 'waiting' },
    );
    await expireOrphanedPendingChecks(db, queue, { now });
    expect(expiredIds(updateMany)).toEqual(['old']);
    expect(getJob).toHaveBeenCalledTimes(1);
  });

  it('mantém a janela de 10 min, limita o lote e só atualiza o que ainda está PENDING', async () => {
    const { db, queue, findMany, updateMany } = setup([{ id: 'a', ageMs: 30 * MIN }], {});
    await expireOrphanedPendingChecks(db, queue, { now });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: 'PENDING', createdAt: { lte: ago(PENDING_CHECK_WINDOW_MS) } },
        orderBy: { createdAt: 'asc' },
        take: PENDING_CHECK_SWEEP_LIMIT,
      }),
    );
    expect(PENDING_CHECK_SWEEP_LIMIT).toBe(500);
    expect(updateMany).toHaveBeenCalledWith({ where: { id: { in: ['a'] }, status: 'PENDING' }, data: { status: 'FAILED_AI' } });
  });
});
