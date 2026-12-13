import { z } from 'zod';
import { httpsUrl } from './safe-schemas.ts';
import { trailSlugSchema } from './public-code.ts';

export const LESSON_SECTIONS = [
  'Objetivo',
  'Explicação',
  'Exemplo',
  'Armadilhas comuns',
  'Explique com suas palavras',
  'Resumo para a IA',
] as const;
export const CHALLENGE_SECTIONS = [
  'Contexto',
  'O que construir',
  'Requisitos',
  'Como entregar',
  'Como será avaliado',
] as const;
export const RUBRIC_SECTIONS = [
  'architecture',
  'security',
  'codeQuality',
  'tests',
  'readme',
  'Foco da entrevista',
] as const;

export const difficultySchema = z.enum(['EASY', 'MEDIUM', 'HARD']);
export type Difficulty = z.infer<typeof difficultySchema>;

const key = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'chave em kebab-case');

const lessonSchema = z
  .strictObject({
    key,
    title: z.string().min(1).max(120),
    type: z.enum(['VIDEO', 'TEXT']),
    contentUrl: httpsUrl.optional(),
    durationSec: z.number().int().positive().max(14_400),
    // Só dentro de aulas/: o ContentService ainda confere o caminho resolvido.
    file: z.string().regex(/^aulas\/[a-z0-9-]+\.md$/, 'arquivo deve ser aulas/<chave>.md'),
  })
  .refine((l) => l.type !== 'VIDEO' || l.contentUrl !== undefined, {
    message: 'aula VIDEO exige contentUrl',
    path: ['contentUrl'],
  });

const moduleSchema = z.strictObject({
  key,
  title: z.string().min(1).max(120),
  position: z.number().int().min(1),
  unlockMinScore: z.number().min(0).max(5).optional(),
  lessons: z.array(lessonSchema).length(3),
});

export const trailManifestSchema = z.strictObject({
  slug: trailSlugSchema,
  name: z.string().min(1).max(80),
  description: z.string().min(1).max(500),
  modules: z.array(moduleSchema).length(2),
});
export type TrailManifest = z.infer<typeof trailManifestSchema>;

export const questionFileSchema = z.strictObject({
  questions: z.array(
    z.strictObject({
      key,
      moduleKey: key,
      difficulty: difficultySchema,
      statement: z.string().min(10).max(500),
      options: z.array(z.string().min(1).max(300)).length(4),
      answer: z.number().int().min(0).max(3),
      source: z.enum(['AI', 'HUMAN']),
      reviewed: z.boolean(),
    }),
  ),
});
export type QuestionFile = z.infer<typeof questionFileSchema>;

/** Divide o markdown em seções "## Título", ignorando blocos de código. */
function parseSections(markdown: string): Map<string, string> {
  const sections = new Map<string, string[]>();
  let current: string[] | null = null;
  let inFence = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    const heading = inFence ? null : /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      current = [];
      if (!sections.has(heading[1]!)) sections.set(heading[1]!, current);
      continue;
    }
    current?.push(line);
  }
  return new Map([...sections].map(([title, lines]) => [title, lines.join('\n').trim()]));
}

/** Títulos "## X" exigidos que não aparecem no markdown. */
export function missingSections(markdown: string, required: readonly string[]): string[] {
  const found = parseSections(markdown);
  return required.filter((title) => !found.has(title));
}

/** Conteúdo da seção "## title" (vazio se não existir). Cabeçalhos dentro de cercas não contam. */
export function lessonSection(markdown: string, title: string): string {
  return parseSections(markdown).get(title) ?? '';
}

/** Conteúdo da seção "Resumo para a IA" (vazio se não existir). */
export function lessonSummary(markdown: string): string {
  return lessonSection(markdown, 'Resumo para a IA');
}
