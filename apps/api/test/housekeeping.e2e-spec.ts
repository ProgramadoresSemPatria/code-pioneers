import { randomUUID } from 'node:crypto';
import type { Queue } from 'bullmq';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runHousekeeping as runHk } from '../src/jobs/housekeeping';
import { createAiQueue } from '../src/jobs/queues';
import { comprehensionJobId } from '../src/lessons/pending-checks';
import {
  createCompletedAssessment,
  createEnrollment,
  createUser,
  disconnectTestPrisma,
  getTestPrisma,
  resetDb,
} from './factories';

const MIN = 60_000;
const HOUR = 60 * MIN;

describe('faxina periódica (e2e, Postgres)', () => {
  const prisma = getTestPrisma();
  // Redis real, fila isolada por prefixo e SEM worker: o job fica `waiting` até a gente removê-lo.
  let aiQueue: Queue;
  const runHousekeeping = (db: typeof prisma) => runHk(db, aiQueue);
  beforeAll(() => {
    aiQueue = createAiQueue({ prefix: `cp-test-hk-e2e-${randomUUID().slice(0, 8)}`, queueName: `ai-hk-${randomUUID().slice(0, 8)}` });
  });
  beforeEach(resetDb);
  afterAll(async () => {
    await aiQueue.obliterate({ force: true });
    await aiQueue.close();
    await disconnectTestPrisma();
  });

  let seq = 0;
  async function lessonFor(enrollmentId: string) {
    const e = await prisma.enrollment.findUniqueOrThrow({ where: { id: enrollmentId }, select: { trailId: true } });
    const n = ++seq;
    const mod = await prisma.module.create({ data: { key: `m-${n}-${enrollmentId}`, trailId: e.trailId, title: 'M', position: n } });
    return prisma.lesson.create({
      data: { key: `l-${n}-${enrollmentId}`, moduleId: mod.id, title: 'L', type: 'TEXT', durationSec: 60, position: 1 },
    });
  }

  it('checks PENDING: só o antigo vira FAILED_AI; o recente e os já concluídos ficam', async () => {
    const user = await createUser();
    const enrollment = await createEnrollment({ userId: user.id });
    const lessons = [await lessonFor(enrollment.id), await lessonFor(enrollment.id), await lessonFor(enrollment.id)];
    const mk = (lessonId: string, status: 'PENDING' | 'DONE', ageMs: number) =>
      prisma.comprehensionCheck.create({
        data: { enrollmentId: enrollment.id, lessonId, status, responseText: 'x', createdAt: new Date(Date.now() - ageMs) },
      });
    const old = await mk(lessons[0]!.id, 'PENDING', 11 * MIN);
    const fresh = await mk(lessons[1]!.id, 'PENDING', 2 * MIN);
    const done = await mk(lessons[2]!.id, 'DONE', 3 * HOUR);

    const res = await runHousekeeping(prisma);
    expect(res.expiredChecks).toBe(1);
    const st = async (id: string) => (await prisma.comprehensionCheck.findUniqueOrThrow({ where: { id } })).status;
    expect(await st(old.id)).toBe('FAILED_AI');
    expect(await st(fresh.id)).toBe('PENDING');
    expect(await st(done.id)).toBe('DONE');

    expect((await runHousekeeping(prisma)).expiredChecks).toBe(0); // idempotente
  });

  it('check PENDING antigo com job ainda na fila não expira; sem o job, expira; acima de 2 h expira mesmo na fila', async () => {
    const user = await createUser();
    const enrollment = await createEnrollment({ userId: user.id });
    const [l1, l2] = [await lessonFor(enrollment.id), await lessonFor(enrollment.id)];
    const mk = (lessonId: string, ageMs: number) =>
      prisma.comprehensionCheck.create({
        data: { enrollmentId: enrollment.id, lessonId, status: 'PENDING', responseText: 'x', createdAt: new Date(Date.now() - ageMs) },
      });
    const queued = await mk(l1.id, 30 * MIN);
    const stuck = await mk(l2.id, 3 * HOUR);
    await aiQueue.add('comprehension.evaluate', { checkId: queued.id }, { jobId: comprehensionJobId(queued.id) });
    await aiQueue.add('comprehension.evaluate', { checkId: stuck.id }, { jobId: comprehensionJobId(stuck.id) });
    const st = async (id: string) => (await prisma.comprehensionCheck.findUniqueOrThrow({ where: { id } })).status;

    expect((await runHousekeeping(prisma)).expiredChecks).toBe(1); // só o de 3 h (teto absoluto)
    expect(await st(queued.id)).toBe('PENDING');
    expect(await st(stuck.id)).toBe('FAILED_AI');

    await (await aiQueue.getJob(comprehensionJobId(queued.id)))!.remove();
    expect((await runHousekeeping(prisma)).expiredChecks).toBe(1);
    expect(await st(queued.id)).toBe('FAILED_AI');
  });

  it('LoginThrottle: apaga a antiga e destravada; mantém recente e a ainda travada', async () => {
    const user = await createUser();
    const at = (h: number) => new Date(Date.now() - h * HOUR);
    const row = (ipHash: string, updatedAt: Date, lockedUntil: Date | null) =>
      prisma.loginThrottle.create({ data: { userId: user.id, ipHash, failures: 3, lockedUntil, updatedAt } });
    await row('antiga-livre', at(25), null);
    await row('antiga-expirada', at(30), at(29));
    await row('recente', at(1), null);
    await row('antiga-travada', at(25), new Date(Date.now() + 10 * MIN));

    const res = await runHousekeeping(prisma);
    expect(res.loginThrottles).toBe(2);
    const left = (await prisma.loginThrottle.findMany({ select: { ipHash: true } })).map((r) => r.ipHash).sort();
    expect(left).toEqual(['antiga-travada', 'recente']);
  });

  it('PracticalAttempt: apaga com mais de 48 h e mantém as mais novas', async () => {
    const user = await createUser();
    const enrollment = await createEnrollment({ userId: user.id });
    const a = await createCompletedAssessment(enrollment.id, 'PRACTICAL', 20);
    await prisma.practicalAttempt.createMany({
      data: [49, 30, 1].map((h) => ({ userId: user.id, assessmentId: a.id, createdAt: new Date(Date.now() - h * HOUR) })),
    });
    expect((await runHousekeeping(prisma)).practicalAttempts).toBe(1);
    expect(await prisma.practicalAttempt.count()).toBe(2);
  });
});
