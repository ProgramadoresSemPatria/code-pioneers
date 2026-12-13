import { comprehensionResultSchema } from '@cp/shared/ai-schemas/comprehension';
import { lessonSummary } from '@cp/shared/content';
import { trailSlugSchema } from '@cp/shared/public-code';
import type { JobMap } from '@cp/shared/queues';
import { assertTransition } from '@cp/shared/transitions';
import type { ContentService } from '../../content/content.service';
import { isWritableStatus, WRITABLE_STATUSES } from '../../enrollments/module-states';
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
 *
 * Matrícula já finalizada (fora de IN_PROGRESS/ASSESSING): o check vira `FAILED_AI` sem chamar a IA,
 * e o `DONE` só é gravado se a matrícula ainda aceitar escrita. Assim a nota de acompanhamento não
 * muda depois da finalização (ADR 0019).
 */
export function createComprehensionProcessor({ prisma, ai, content }: ComprehensionDeps) {
  return async ({ checkId }: JobMap['comprehension.evaluate']): Promise<void> => {
    const check = await prisma.comprehensionCheck.findUnique({
      where: { id: checkId },
      select: {
        status: true,
        enrollmentId: true,
        responseText: true,
        enrollment: { select: { status: true } },
        lesson: { select: { key: true, title: true, archivedAt: true, module: { select: { archivedAt: true, trail: { select: { slug: true } } } } } },
      },
    });
    // Já avaliado (ou marcado como falho): um reenvio do job não faz nada.
    if (check?.status !== 'PENDING') return;
    // Aula arquivada (ADR 0023) não conta para a nota e o conteúdo pode ter saído de `content/`:
    // mesmo destino da matrícula finalizada, sem chamar a IA.
    if (!isWritableStatus(check.enrollment.status) || check.lesson.archivedAt != null || check.lesson.module.archivedAt != null) {
      await markStale(prisma, checkId);
      return;
    }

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
    // Só grava se ainda estiver PENDING (não sobrescreve um FAILED_AI que chegou durante a chamada)
    // e se a matrícula não foi finalizada nesse meio-tempo. O FOR SHARE espera o FOR UPDATE do
    // finalize (um SELECT comum, como o filtro de status, não esperaria): issue #35.
    const { count } = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Enrollment" WHERE id = ${check.enrollmentId} FOR SHARE`;
      return tx.comprehensionCheck.updateMany({
        where: { id: checkId, status: 'PENDING', enrollment: { status: { in: [...WRITABLE_STATUSES] } } },
        data: { status: 'DONE', aiLevel: data.level, aiFeedback: data.feedback },
      });
    });
    if (count === 0) await markStale(prisma, checkId);
  };
}

/** Check de matrícula finalizada: sai de PENDING sem nota (não conta para o acompanhamento). */
async function markStale(prisma: PrismaClient, checkId: string): Promise<void> {
  assertTransition('check', 'PENDING', 'FAILED_AI');
  await prisma.comprehensionCheck.updateMany({
    where: { id: checkId, status: 'PENDING' },
    data: { status: 'FAILED_AI' },
  });
}
