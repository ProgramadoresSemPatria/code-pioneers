import type { Prisma } from '@prisma/client';

/**
 * Conteúdo "vivo" da trilha (ADR 0023). O seed arquiva (`archivedAt`) aula e módulo que saíram do
 * `trail.json` em vez de apagar, para não perder `LessonProgress` nem `ComprehensionCheck`.
 * Toda leitura que representa a trilha atual (visão geral, acesso à aula, nota, certificado) usa
 * estes filtros; o histórico do aluno continua no banco.
 */

/** Módulo da trilha atual. */
export const ACTIVE_MODULE = { archivedAt: null } satisfies Prisma.ModuleWhereInput;

/** Aula da trilha atual: não arquivada e dentro de módulo não arquivado. */
export const ACTIVE_LESSON = {
  archivedAt: null,
  module: { archivedAt: null },
} satisfies Prisma.LessonWhereInput;

/** Aula não arquivada, para relação `lessons` dentro de um módulo já filtrado por `ACTIVE_MODULE`. */
export const ACTIVE_LESSON_IN_MODULE = { archivedAt: null } satisfies Prisma.LessonWhereInput;
