import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { comprehensionResultSchema } from '@cp/shared/ai-schemas/comprehension';
import { JOB_OPTS } from '@cp/shared/queues';
import type { AssessmentStatus, CheckStatus } from '@cp/shared/transitions';
import { Queue, QueueEvents, UnrecoverableError, Worker } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  SYSTEM_QUEUE,
  createAiQueue,
  createAiWorker,
  createSystemQueue,
  createSystemWorker,
  enqueueAiJob,
  isFinalFailure,
  markFailedAi,
  parseRedisUrl,
  redisConnection,
  scheduleHousekeeping,
  type FailedAiStore,
} from './queues';
import { HOUSEKEEPING_JOB } from './housekeeping';
import { AiConfigError, AiRefusalError, AiService } from './ai/ai.service';
import type { Processors } from './processors';

const PREFIX = 'cp-test';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];

describe('enqueueAiJob (prazo)', () => {
  it('com a fila travada (Redis fora do ar) rejeita no prazo em vez de esperar para sempre', async () => {
    const stuck = { add: () => new Promise<never>(() => undefined) } as unknown as Queue;
    await expect(
      enqueueAiJob(stuck, 'comprehension.evaluate', { checkId: 'c' }, undefined, { timeoutMs: 30 }),
    ).rejects.toThrow(/prazo|respondeu/);
  });
});

describe('JOB_OPTS', () => {
  it('guarda jobs que falharam por 7 dias', () => {
    expect(JOB_OPTS.removeOnFail).toEqual({ age: 7 * 24 * 3600 });
  });

  it('configura attempts: 3 e backoff exponencial de 2000 ms', () => {
    expect(JOB_OPTS.attempts).toBe(3);
    expect(JOB_OPTS.backoff).toEqual({ type: 'exponential', delay: 2000 });
  });
});

describe('fila system', () => {
  let systemQueue: Queue;
  let worker: Worker;
  let events: QueueEvents;

  beforeAll(async () => {
    const { host } = parseRedisUrl(process.env.REDIS_URL ?? 'redis://localhost:6379');
    if (!LOCAL_HOSTS.includes(host)) {
      throw new Error('queues.test recusa rodar contra um Redis não local');
    }
    systemQueue = createSystemQueue({ prefix: PREFIX });
    worker = createSystemWorker({ prefix: PREFIX });
    events = new QueueEvents(SYSTEM_QUEUE, { connection: redisConnection(), prefix: PREFIX });
    await events.waitUntilReady();
    await worker.waitUntilReady();
  });

  afterAll(async () => {
    await systemQueue?.obliterate({ force: true });
    await worker?.close();
    await events?.close();
    await systemQueue?.close();
  });

  it('system.ping devolve pong', async () => {
    const job = await systemQueue.add('system.ping', {});
    expect(await job.waitUntilFinished(events, 5000)).toBe('pong');
  });
});

describe('faxina periódica (scheduler na fila system)', () => {
  const hkPrefix = `cp-test-hk-${randomUUID().slice(0, 8)}`;
  let queue: Queue;
  let worker: Worker | undefined;

  beforeAll(() => {
    const { host } = parseRedisUrl(process.env.REDIS_URL ?? 'redis://localhost:6379');
    if (!LOCAL_HOSTS.includes(host)) throw new Error('queues.test recusa rodar contra um Redis não local');
    queue = createSystemQueue({ prefix: hkPrefix });
  });

  afterAll(async () => {
    await worker?.close();
    await queue?.obliterate({ force: true });
    await queue?.close();
  });

  it('agendar várias vezes (várias réplicas) deixa um único scheduler, de 5 min', async () => {
    await scheduleHousekeeping(queue);
    await scheduleHousekeeping(queue);
    await scheduleHousekeeping(queue);
    const schedulers = await queue.getJobSchedulers();
    expect(schedulers).toHaveLength(1);
    expect(schedulers[0]).toMatchObject({ key: HOUSEKEEPING_JOB, name: HOUSEKEEPING_JOB, every: 300_000 });
  });

  it('o worker executa a faxina quando o job dispara e devolve só contagens', async () => {
    const hk = vi.fn().mockResolvedValue({ expiredChecks: 1, loginThrottles: 2, practicalAttempts: 3 });
    const fast = createSystemQueue({ prefix: `${hkPrefix}-fast` });
    worker = createSystemWorker({ prefix: `${hkPrefix}-fast`, housekeeping: hk });
    try {
      await scheduleHousekeeping(fast, 100);
      await vi.waitFor(() => expect(hk).toHaveBeenCalled(), { timeout: 5000 });
    } finally {
      await worker.close();
      await fast.obliterate({ force: true });
      await fast.close();
    }
  });
});

describe('fila ai (retry e FAILED_AI)', () => {
  const queueName = `ai-test-${randomUUID().slice(0, 8)}`;
  let aiQueue: Queue;
  let worker: Worker;

  afterAll(async () => {
    await aiQueue?.obliterate({ force: true });
    await worker?.close();
    await aiQueue?.close();
  });

  it('só marca FAILED_AI na 3ª falha definitiva (não na 1ª nem na 2ª)', async () => {
    const { host } = parseRedisUrl(process.env.REDIS_URL ?? 'redis://localhost:6379');
    if (!LOCAL_HOSTS.includes(host)) {
      throw new Error('queues.test recusa rodar contra um Redis não local');
    }

    const checks = new Map<string, CheckStatus>([['chk-1', 'PENDING']]);
    const assessments = new Map<string, AssessmentStatus>([['asm-1', 'AWAITING_AI']]);
    const store: FailedAiStore = {
      getCheckStatus: (id) => Promise.resolve(checks.get(id) ?? null),
      setCheckStatus: (id, status) => {
        checks.set(id, status);
        return Promise.resolve();
      },
      getAssessmentStatus: (id) => Promise.resolve(assessments.get(id) ?? null),
      setAssessmentStatus: (id, status) => {
        assessments.set(id, status);
        return Promise.resolve();
      },
    };

    const statusBeforeAttempt: CheckStatus[] = [];
    let attempts = 0;

    const testProcessors: Processors = {
      'comprehension.evaluate': (data) => {
        attempts += 1;
        statusBeforeAttempt.push(checks.get(data.checkId)!);
        return Promise.reject(new Error(`falha simulada #${attempts}`));
      },
      'practical.review': () => Promise.resolve(),
      'interview.advance': () => Promise.resolve(),
    };

    let resolveFinal!: () => void;
    const finalDone = new Promise<void>((resolve) => {
      resolveFinal = resolve;
    });
    const finalCalls: number[] = [];

    aiQueue = createAiQueue({
      prefix: PREFIX,
      queueName,
      defaultJobOptions: {
        ...JOB_OPTS,
        backoff: { type: 'exponential', delay: 20 },
      },
    });

    worker = createAiWorker({
      prefix: PREFIX,
      queueName,
      processors: testProcessors,
      onFinalFailure: async (info) => {
        finalCalls.push(info.attemptsMade);
        await markFailedAi(store, info);
        resolveFinal();
      },
    });
    await worker.waitUntilReady();

    await enqueueAiJob(aiQueue, 'comprehension.evaluate', { checkId: 'chk-1' }, {
      backoff: { type: 'exponential', delay: 20 },
    });

    await Promise.race([
      finalDone,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout aguardando falha definitiva')), 5000),
      ),
    ]);

    expect(attempts).toBe(3);
    // Antes da 1ª, 2ª e 3ª tentativas, ainda não tinha virado FAILED_AI
    expect(statusBeforeAttempt).toEqual(['PENDING', 'PENDING', 'PENDING']);
    expect(finalCalls).toEqual([3]);
    expect(checks.get('chk-1')).toBe('FAILED_AI');

    // Também valida markFailedAi para assessment (AWAITING_AI -> FAILED_AI)
    await markFailedAi(store, {
      name: 'practical.review',
      data: { assessmentId: 'asm-1' },
      attemptsMade: 3,
      error: new Error('erro definitivo'),
    });
    expect(assessments.get('asm-1')).toBe('FAILED_AI');
  });

  it('loga erro de onFinalFailure com nome do job e id do registro, sem vazar payload', async () => {
    const { host } = parseRedisUrl(process.env.REDIS_URL ?? 'redis://localhost:6379');
    if (!LOCAL_HOSTS.includes(host)) {
      throw new Error('queues.test recusa rodar contra um Redis não local');
    }

    const errQueueName = `ai-err-${randomUUID().slice(0, 8)}`;
    const errQueue = createAiQueue({
      prefix: PREFIX,
      queueName: errQueueName,
      defaultJobOptions: { attempts: 1 },
    });

    let resolveLogged!: () => void;
    const logged = new Promise<void>((resolve) => {
      resolveLogged = resolve;
    });
    const errorLog = vi.fn(() => {
      resolveLogged();
    });

    const errWorker = createAiWorker({
      prefix: PREFIX,
      queueName: errQueueName,
      processors: {
        'comprehension.evaluate': () => Promise.reject(new Error('falha da IA')),
        'practical.review': () => Promise.resolve(),
        'interview.advance': () => Promise.resolve(),
      },
      onFinalFailure: () => Promise.reject(new Error('db indisponível')),
      logger: { error: errorLog },
    });

    try {
      await errWorker.waitUntilReady();
      await errQueue.add(
        'comprehension.evaluate',
        { checkId: 'chk-err-1', secretStudentText: 'CONTEUDO_SENSIVEL_NAO_LOGAR' },
        { attempts: 1 },
      );

      await Promise.race([
        logged,
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('timeout aguardando log de onFinalFailure')), 5000),
        ),
      ]);

      expect(errorLog).toHaveBeenCalledTimes(1);
      const loggedText = (errorLog.mock.calls as unknown[][])[0]!.map(String).join(' ');
      expect(loggedText).toContain('comprehension.evaluate');
      expect(loggedText).toContain('chk-err-1');
      expect(loggedText).toContain('db indisponível');
      expect(loggedText).not.toContain('CONTEUDO_SENSIVEL_NAO_LOGAR');
    } finally {
      await errQueue.obliterate({ force: true });
      await errWorker.close();
      await errQueue.close();
    }
  });
});

describe('isFinalFailure', () => {
  const job = (attemptsMade: number, attempts = 3) => ({ attemptsMade, opts: { attempts } });

  it('UnrecoverableError é falha final já na 1ª tentativa', () => {
    expect(isFinalFailure(job(1), new UnrecoverableError('config'))).toBe(true);
  });

  it('erro comum na 1ª de 3 tentativas não é falha final', () => {
    expect(isFinalFailure(job(1), new Error('x'))).toBe(false);
    expect(isFinalFailure(job(1))).toBe(false);
  });

  it('esgotar as tentativas continua sendo falha final', () => {
    expect(isFinalFailure(job(3), new Error('x'))).toBe(true);
    expect(isFinalFailure(undefined)).toBe(false);
  });
});

describe('fila ai (erro de configuração desiste na hora)', () => {
  const queueName = `ai-cfg-${randomUUID().slice(0, 8)}`;
  let aiQueue: Queue;
  let worker: Worker;
  let promptsDir: string;

  afterAll(async () => {
    await aiQueue?.obliterate({ force: true });
    await worker?.close();
    await aiQueue?.close();
    if (promptsDir) rmSync(promptsDir, { recursive: true, force: true });
  });

  it('variável ausente no prompt: o job roda uma única vez e o check vira FAILED_AI', async () => {
    const checks = new Map<string, CheckStatus>([['chk-cfg', 'PENDING']]);
    const store: FailedAiStore = {
      getCheckStatus: (id) => Promise.resolve(checks.get(id) ?? null),
      setCheckStatus: (id, status) => {
        checks.set(id, status);
        return Promise.resolve();
      },
      getAssessmentStatus: () => Promise.resolve(null),
      setAssessmentStatus: () => Promise.resolve(),
    };
    promptsDir = mkdtempSync(join(tmpdir(), 'cp-prompts-'));
    writeFileSync(join(promptsDir, 'comprehension.v1.md'), 'Aula: {{variavelQueNaoExiste}}');
    const ai = new AiService({ mode: 'live', model: 'm', promptsDir });

    let runs = 0;
    let thrown: unknown;
    const testProcessors: Processors = {
      'comprehension.evaluate': async () => {
        runs += 1;
        try {
          await ai.run('comprehension', { system: {}, submission: 'x' }, comprehensionResultSchema);
        } catch (err) {
          thrown = err;
          throw err;
        }
      },
      'practical.review': () => Promise.resolve(),
      'interview.advance': () => Promise.resolve(),
    };

    let resolveFinal!: () => void;
    const finalDone = new Promise<void>((resolve) => {
      resolveFinal = resolve;
    });

    aiQueue = createAiQueue({ prefix: PREFIX, queueName });
    worker = createAiWorker({
      prefix: PREFIX,
      queueName,
      processors: testProcessors,
      onFinalFailure: async (info) => {
        await markFailedAi(store, info);
        resolveFinal();
      },
    });
    await worker.waitUntilReady();
    await enqueueAiJob(aiQueue, 'comprehension.evaluate', { checkId: 'chk-cfg' }, {
      backoff: { type: 'exponential', delay: 20 },
    });

    await Promise.race([
      finalDone,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout aguardando falha definitiva')), 5000),
      ),
    ]);
    // Dá tempo para uma eventual nova tentativa (que não deve existir).
    await new Promise((r) => setTimeout(r, 300));

    expect(thrown).toBeInstanceOf(AiConfigError);
    expect(runs).toBe(1);
    expect(checks.get('chk-cfg')).toBe('FAILED_AI');
  });
});

describe('fila ai (refusal da IA desiste na hora)', () => {
  const queueName = `ai-refusal-${randomUUID().slice(0, 8)}`;
  let aiQueue: Queue;
  let worker: Worker;

  afterAll(async () => {
    await aiQueue?.obliterate({ force: true });
    await worker?.close();
    await aiQueue?.close();
  });

  it('refusal da IA: o job roda uma única vez (sem pagar 3 vezes) e o check vira FAILED_AI', async () => {
    const checks = new Map<string, CheckStatus>([['chk-refusal', 'PENDING']]);
    const store: FailedAiStore = {
      getCheckStatus: (id) => Promise.resolve(checks.get(id) ?? null),
      setCheckStatus: (id, status) => {
        checks.set(id, status);
        return Promise.resolve();
      },
      getAssessmentStatus: () => Promise.resolve(null),
      setAssessmentStatus: () => Promise.resolve(),
    };
    let runs = 0;
    let thrown: unknown;
    const testProcessors: Processors = {
      'comprehension.evaluate': () => {
        runs += 1;
        const err = new AiRefusalError('resposta da IA recusada (refusal) na tarefa "comprehension"');
        thrown = err;
        return Promise.reject(err);
      },
      'practical.review': () => Promise.resolve(),
      'interview.advance': () => Promise.resolve(),
    };

    let resolveFinal!: () => void;
    const finalDone = new Promise<void>((resolve) => {
      resolveFinal = resolve;
    });

    aiQueue = createAiQueue({ prefix: PREFIX, queueName });
    worker = createAiWorker({
      prefix: PREFIX,
      queueName,
      processors: testProcessors,
      onFinalFailure: async (info) => {
        await markFailedAi(store, info);
        resolveFinal();
      },
    });
    await worker.waitUntilReady();
    await enqueueAiJob(aiQueue, 'comprehension.evaluate', { checkId: 'chk-refusal' }, {
      backoff: { type: 'exponential', delay: 20 },
    });

    await Promise.race([
      finalDone,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout aguardando falha definitiva')), 5000),
      ),
    ]);
    // Dá tempo para uma eventual nova tentativa (que não deve existir).
    await new Promise((r) => setTimeout(r, 300));

    expect(thrown).toBeInstanceOf(AiRefusalError);
    expect(runs).toBe(1);
    expect(checks.get('chk-refusal')).toBe('FAILED_AI');
  });
});
