import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEnrollment, createPracticalWithReview, disconnectTestPrisma, getTestPrisma, resetDb } from './factories';
import type { GithubClient } from '../src/assessments/github.client';
import { ContentService } from '../src/content/content.service';
import { AiService } from '../src/jobs/ai/ai.service';
import { createInterviewAdvance } from '../src/jobs/processors/interview-advance';

const SHA = '0123456789abcdef0123456789abcdef01234567'; // o mesmo da factory createPracticalWithReview

describe('interview.advance: snapshot do código do prático (#46)', () => {
  let contentDir: string;
  let content: ContentService;
  const ai = new AiService({ mode: 'mock', model: 'mock' });
  const prisma = getTestPrisma();

  beforeAll(() => {
    contentDir = mkdtempSync(join(tmpdir(), 'cp-content-'));
    mkdirSync(join(contentDir, 'full-stack-engineer'));
    writeFileSync(join(contentDir, 'full-stack-engineer', 'desafio.md'), '# Desafio');
    writeFileSync(join(contentDir, 'full-stack-engineer', 'rubrica.md'), '## Foco da entrevista\nArquitetura.');
    content = new ContentService(contentDir);
  });
  afterAll(async () => {
    rmSync(contentDir, { recursive: true, force: true });
    await disconnectTestPrisma();
  });
  beforeEach(resetDb);

  async function interviewAwaitingAi() {
    const enrollment = await createEnrollment({ status: 'ASSESSING' });
    const practical = await createPracticalWithReview(enrollment.id);
    const interview = await prisma.assessment.create({
      data: { enrollmentId: enrollment.id, type: 'INTERVIEW', status: 'AWAITING_AI', maxScore: 35 },
    });
    return { interviewId: interview.id, practicalId: practical.id };
  }

  function makeGithub(down = false) {
    const tree = down
      ? vi.fn().mockRejectedValue(new Error('GitHub fora do ar'))
      : vi.fn().mockResolvedValue([{ path: 'src/app.ts', size: 20 }]);
    const file = vi.fn().mockResolvedValue('export const x = 1;');
    return { tree, file, client: { tree, file } as unknown as GithubClient };
  }
  const run = (github: GithubClient) => createInterviewAdvance({ prisma, ai, content, github });
  const snapshotOf = async (practicalId: string) =>
    (await prisma.practicalSubmission.findUniqueOrThrow({ where: { assessmentId: practicalId } })).codeSnapshot;
  const reopen = (id: string) =>
    prisma.assessment.update({ where: { id }, data: { status: 'AWAITING_AI' } });

  it('1ª rodada baixa e grava o snapshot; 2ª rodada não chama o GitHub', async () => {
    const { interviewId, practicalId } = await interviewAwaitingAi();
    const gh = makeGithub();
    await run(gh.client)({ assessmentId: interviewId });
    expect(gh.tree).toHaveBeenCalledTimes(1);
    expect(await snapshotOf(practicalId)).toEqual({ sha: SHA, files: [{ path: 'src/app.ts', content: 'export const x = 1;' }] });

    // o aluno respondeu e a 2ª rodada é avaliada; o GitHub não pode ser consultado
    await prisma.interviewTurn.create({ data: { assessmentId: interviewId, turnNo: 2, speaker: 'CANDIDATE', text: 'Resposta' } });
    await reopen(interviewId);
    const gh2 = makeGithub(true);
    await run(gh2.client)({ assessmentId: interviewId });
    expect(gh2.tree).not.toHaveBeenCalled();
    expect(gh2.file).not.toHaveBeenCalled();
    expect(await prisma.interviewTurn.count({ where: { assessmentId: interviewId } })).toBe(3);
  });

  it('commitSha diferente do snapshot rebaixa e regrava; snapshot corrompido idem', async () => {
    const { interviewId, practicalId } = await interviewAwaitingAi();
    await prisma.practicalSubmission.update({
      where: { assessmentId: practicalId },
      data: { codeSnapshot: { sha: 'f'.repeat(40), files: [{ path: 'velho.ts', content: 'x' }] } },
    });
    const gh = makeGithub();
    await run(gh.client)({ assessmentId: interviewId });
    expect(gh.tree).toHaveBeenCalledTimes(1);
    expect((await snapshotOf(practicalId) as { sha: string }).sha).toBe(SHA);

    await prisma.practicalSubmission.update({ where: { assessmentId: practicalId }, data: { codeSnapshot: { sha: SHA, files: 'lixo' } } });
    await prisma.interviewTurn.deleteMany({ where: { assessmentId: interviewId } });
    await reopen(interviewId);
    const gh2 = makeGithub();
    await run(gh2.client)({ assessmentId: interviewId });
    expect(gh2.tree).toHaveBeenCalledTimes(1);
    expect(((await snapshotOf(practicalId)) as { files: unknown[] }).files).toHaveLength(1);
  });

  it('GitHub fora do ar com snapshot válido: a entrevista segue; sem snapshot, o erro sobe', async () => {
    const { interviewId, practicalId } = await interviewAwaitingAi();
    const down = makeGithub(true);
    await expect(run(down.client)({ assessmentId: interviewId })).rejects.toThrow('GitHub fora do ar');

    await prisma.practicalSubmission.update({
      where: { assessmentId: practicalId },
      data: { codeSnapshot: { sha: SHA, files: [{ path: 'src/app.ts', content: 'x' }] } },
    });
    await run(down.client)({ assessmentId: interviewId });
    expect(down.tree).toHaveBeenCalledTimes(1); // só a chamada da tentativa sem snapshot
    expect((await prisma.assessment.findUniqueOrThrow({ where: { id: interviewId } })).status).toBe('IN_PROGRESS');
  });
});
