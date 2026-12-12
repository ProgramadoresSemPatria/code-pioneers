import { comprehensionResultSchema } from '@cp/shared/ai-schemas/comprehension';
import { lessonSummary } from '@cp/shared/content';
import { trailSlugSchema } from '@cp/shared/public-code';
import type { JobMap } from '@cp/shared/queues';
import { assertTransition } from '@cp/shared/transitions';
import type { ContentService } from '../../content/content.service';
import type { PrismaClient } from '../../prisma/prisma';
import { AiConfigError, type AiService } from '../ai/ai.service';

export interface ComprehensionDeps {
  prisma: PrismaClient;
  ai: AiService;
  content: ContentService;
}

/**
 * `comprehension.evaluate`: avalia a explicação do aluno e grava `DONE` com `aiLevel` e `aiFeedback`.
 * Não registra em log o texto do aluno nem o resumo da aula. Falha da IA propaga (o BullMQ tenta
 * de novo e, na falha final, o worker grava `FAILED_AI`).
 */
export function createComprehensionProcessor({ prisma, ai, content }: ComprehensionDeps) {
  return async ({ checkId }: JobMap['comprehension.evaluate']): Promise<void> => {
    const check = await prisma.comprehensionCheck.findUnique({
      where: { id: checkId },
      select: {
        status: true,
        responseText: true,
        lesson: { select: { key: true, title: true, module: { select: { trail: { select: { slug: true } } } } } },
      },
    });
    // Já avaliado (ou marcado como falho): um reenvio do job não faz nada.
    if (check?.status !== 'PENDING') return;

    const slug = trailSlugSchema.safeParse(check.lesson.module.trail.slug);
    const prefix = slug.success ? `${slug.data}:` : '';
    const markdown =
      slug.success && check.lesson.key.startsWith(prefix)
        ? content.loadTrail(slug.data).lessons[check.lesson.key.slice(prefix.length)]
        : undefined;
    if (markdown === undefined) throw new AiConfigError('conteúdo da aula não encontrado');

    const { data } = await ai.run(
      'comprehension',
      {
        system: { lessonTitle: check.lesson.title, lessonContent: lessonSummary(markdown) },
        submission: check.responseText,
      },
      comprehensionResultSchema,
    );

    assertTransition('check', 'PENDING', 'DONE');
    // Só grava se ainda estiver PENDING: não sobrescreve um FAILED_AI que chegou durante a chamada.
    await prisma.comprehensionCheck.updateMany({
      where: { id: checkId, status: 'PENDING' },
      data: { status: 'DONE', aiLevel: data.level, aiFeedback: data.feedback },
    });
  };
}
