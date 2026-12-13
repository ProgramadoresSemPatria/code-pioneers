import { Logger } from '@nestjs/common';
import { practicalReviewSchema } from '@cp/shared/ai-schemas/practical';
import type { JobMap } from '@cp/shared/queues';
import { parseGithubUrl, selectFiles } from '@cp/shared/repo';
import { trailSlugSchema } from '@cp/shared/public-code';
import { scorePractical } from '@cp/shared/score';
import { assertTransition } from '@cp/shared/transitions';
import { GithubClient } from '../../assessments/github.client';
import type { ContentService } from '../../content/content.service';
import type { PrismaClient } from '../../prisma/prisma';
import type { AiService } from '../ai/ai.service';

export interface PracticalReviewDeps {
  prisma: PrismaClient;
  ai: AiService;
  content: ContentService;
  github: GithubClient;
}

// ponytail: um GET por arquivo, em série. Com o teto de 80 KB são poucos; paralelizar se o tempo do job incomodar.
const MAX_FILES = 60;
// mesmo teto do selectFiles (80 KB), mas contado sobre os bytes realmente lidos: o tamanho da árvore pode divergir do conteúdo
const MAX_TOTAL_BYTES = 80_000;

const logger = new Logger('practical-review');

/** O conteúdo do aluno nunca pode fechar um bloco `<file>` nem abrir outro. O `<student_submission>` é do `AiService`. */
function neutralize(text: string): string {
  return text.replaceAll(/<(\/?)(file)\b/gi, '&lt;$1$2');
}

export function buildSubmission(files: { path: string; content: string }[]): string {
  return files
    .map((f) => `<file path=${neutralize(JSON.stringify(f.path))}>\n${neutralize(f.content)}\n</file>`)
    .join('\n');
}

/**
 * `practical.review`: lê o repositório pelo `commitSha`, pede o review à IA e grava a nota.
 * Falha sobe para a fila tentar de novo; na última tentativa o worker grava FAILED_AI (`markFailedAi`).
 * Nunca grava nota parcial. Idempotente.
 */
export function createPracticalReview(deps: PracticalReviewDeps) {
  const { prisma } = deps;

  async function review(assessmentId: string): Promise<void> {
    const a = await prisma.assessment.findUnique({
      where: { id: assessmentId },
      select: {
        id: true,
        type: true,
        status: true,
        practicalSubmission: { select: { repoUrl: true, commitSha: true } },
        enrollment: { select: { trail: { select: { slug: true, name: true } } } },
      },
    });
    // já concluído (job repetido), em outro estado ou de outro tipo: nada a fazer
    if (!a || a.type !== 'PRACTICAL' || a.status !== 'AWAITING_AI') return;

    const sub = a.practicalSubmission;
    const repo = sub ? parseGithubUrl(sub.repoUrl) : null;
    if (!sub || !repo || !sub.commitSha) throw new Error('submissão prática sem repositório ou commit');
    const slug = trailSlugSchema.parse(a.enrollment.trail.slug);
    const challenge = deps.content.loadChallenge(slug);
    if (!challenge.rubrica) throw new Error(`trilha ${slug} sem rubrica.md`);

    const sha = sub.commitSha;
    const paths = selectFiles(await deps.github.tree(repo, sha)).slice(0, MAX_FILES);
    const files: { path: string; content: string }[] = [];
    let total = 0;
    for (const path of paths) {
      const content = await deps.github.file(repo, sha, path);
      total += Buffer.byteLength(content);
      if (total > MAX_TOTAL_BYTES) break; // a ordem do selectFiles põe o mais importante primeiro
      files.push({ path, content });
    }

    const { data, model, rubricVersion } = await deps.ai.run(
      'practical-review',
      {
        system: { trailName: a.enrollment.trail.name, challenge: challenge.desafio, rubric: challenge.rubrica },
        submission: buildSubmission(files),
      },
      practicalReviewSchema,
    );

    assertTransition('assessment', 'AWAITING_AI', 'COMPLETED');
    await prisma.$transaction(async (tx) => {
      // condicional: se outro worker concluiu antes, não sobrescreve
      const { count } = await tx.assessment.updateMany({
        where: { id: a.id, status: 'AWAITING_AI' },
        data: {
          status: 'COMPLETED',
          score: scorePractical(data.rubric),
          rubricVersion,
          aiModel: model,
          finishedAt: new Date(),
        },
      });
      if (count === 1) {
        await tx.practicalSubmission.update({
          where: { assessmentId: a.id },
          data: { aiReview: data },
        });
      }
    });
  }

  return async (data: JobMap['practical.review']): Promise<void> => {
    try {
      await review(data.assessmentId);
    } catch (e) {
      // só o tipo do erro vai para o log: nada de conteúdo do repositório, token ou resposta da IA
      logger.error(`falha no review do assessment ${data.assessmentId}: ${e instanceof Error ? e.name : 'erro'}`);
      throw e;
    }
  };
}
