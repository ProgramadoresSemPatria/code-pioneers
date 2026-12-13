import { describe, expect, it, vi } from 'vitest';
import { PENDING_CHECK_WINDOW_MS, expireStalePendingChecks } from './pending-checks';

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
