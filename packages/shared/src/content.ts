import { z } from 'zod';
import { httpsUrl } from './safe-schemas.ts';
import { trailSlugSchema } from './public-code.ts';
import { youtubeId } from './youtube.ts';

export const LESSON_SECTIONS = [
  'Objetivo',
  'Explicação',
  'Exemplo',
  'Armadilhas comuns',
  'Explique com suas palavras',
  'Resumo para a IA',
] as const;
export const VIDEO_GUIDE_SECTIONS = ['Sobre o vídeo', 'Relação com a aula', 'Pontos de atenção'] as const;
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

const videoSchema = z.strictObject({
  url: httpsUrl.refine((u) => youtubeId(u) !== null, { message: 'use uma URL de vídeo do YouTube (watch, youtu.be ou embed)' }),
  title: z.string().min(1).max(160),
  channel: z.string().min(1).max(80),
  durationSec: z.number().int().min(1).max(14_400),
  guide: z.string().regex(/^videos\/[a-z0-9-]+\.md$/, 'arquivo deve ser videos/<chave>.md'),
  reviewed: z.boolean(),
});

const lessonSchema = z
  .strictObject({
    key,
    title: z.string().min(1).max(120),
    type: z.enum(['VIDEO', 'TEXT']),
    contentUrl: httpsUrl.optional(),
    durationSec: z.number().int().positive().max(14_400),
    // Só dentro de aulas/: o ContentService ainda confere o caminho resolvido.
    file: z.string().regex(/^aulas\/[a-z0-9-]+\.md$/, 'arquivo deve ser aulas/<chave>.md'),
    video: videoSchema.optional(),
  })
  .refine((l) => l.type !== 'VIDEO' || l.contentUrl !== undefined, {
    message: 'aula VIDEO exige contentUrl',
    path: ['contentUrl'],
  })
  .refine((l) => l.type !== 'VIDEO' || l.video === undefined, {
    message: 'aula VIDEO usa contentUrl; video é só para aula TEXT',
    path: ['video'],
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

/** Uma linha do markdown, já classificada pelo tokenizador único. */
export interface MarkdownLine {
  /** a linha como veio, com o fim de linha (`\n` ou `\r\n`) quando houver */
  raw: string;
  /** linha de cerca (abertura, conteúdo ou fechamento): nunca é cabeçalho */
  fenced: boolean;
  /** cabeçalho ATX fora de cerca (0 a 3 espaços de recuo, como no CommonMark); `title` já sem `#` finais */
  heading: { level: number; title: string } | null;
}

/**
 * Tokenizador único de markdown: tudo que corta ou entrega uma seção (`parseSections`,
 * `stripSection`) passa por aqui, então a view do aluno e o "Resumo para a IA" nunca divergem.
 * Cercas seguem o CommonMark: abre com 3+ crases ou til (até 3 espaços de recuo) e só fecha com o
 * mesmo caractere, comprimento maior ou igual e sem texto depois. Crase com crase na info string
 * não abre cerca.
 */
export function tokenizeMarkdown(markdown: string): MarkdownLine[] {
  const out: MarkdownLine[] = [];
  let fence: { char: string; len: number } | null = null;
  for (const raw of markdown.split(/(?<=\n)/)) {
    const text = raw.replace(/\r?\n$/, '');
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
    if (fence) {
      if (f && f[1]![0] === fence.char && f[1]!.length >= fence.len && f[2]!.trim() === '') fence = null;
      out.push({ raw, fenced: true, heading: null });
      continue;
    }
    if (f && !(f[1]![0] === '`' && f[2]!.includes('`'))) {
      fence = { char: f[1]![0]!, len: f[1]!.length };
      out.push({ raw, fenced: true, heading: null });
      continue;
    }
    const m = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t#]*$/.exec(text);
    out.push({ raw, fenced: false, heading: m ? { level: m[1]!.length, title: m[2]! } : null });
  }
  return out;
}

/**
 * Cabeçalhos estilo Setext (linha de texto seguida de `===` ou `---`) fora de cerca. O tokenizador só
 * conhece ATX; um Setext renderizaria como título mas escaparia do corte do "Resumo para a IA", então o
 * `content:check` reprova (as aulas devem usar `##`). `line` é 1-based.
 */
export function findSetextHeadings(markdown: string): { line: number; text: string }[] {
  const lines = tokenizeMarkdown(markdown);
  const out: { line: number; text: string }[] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    const cur = lines[i]!;
    const next = lines[i + 1]!;
    if (cur.fenced || cur.heading || next.fenced) continue;
    if (!/^ {0,3}(=+|-+)[ \t]*$/.test(next.raw.replace(/\r?\n$/, ''))) continue;
    const text = cur.raw.replace(/\r?\n$/, '');
    // Só parágrafo: linha em branco, lista, citação, tabela e recuo de código não formam Setext.
    if (text.trim() === '' || /^ {4}/.test(text) || /^ {0,3}([-*+]|\d+[.)])[ \t]/.test(text)) continue;
    if (/^ {0,3}>/.test(text) || text.includes('|')) continue;
    out.push({ line: i + 1, text: text.trim() });
  }
  return out;
}

const norm = (s: string): string => s.trim().replaceAll(/\s+/g, ' ').toLowerCase();

/**
 * Remove de um markdown a seção `title` (qualquer nível de cabeçalho), do cabeçalho até o próximo
 * cabeçalho de mesmo nível ou superior, ou até o fim. Título comparado sem caixa e sem espaços extras.
 * Cabeçalhos dentro de cercas nunca contam; dentro da seção cortada, as cercas saem junto.
 */
export function stripSection(markdown: string, title: string): string {
  const wanted = norm(title);
  let skipLevel: number | null = null;
  let out = '';
  for (const line of tokenizeMarkdown(markdown)) {
    const h = line.heading;
    if (skipLevel !== null) {
      if (h && h.level <= skipLevel) skipLevel = null;
      else continue;
    }
    if (h && norm(h.title) === wanted) {
      skipLevel = h.level;
      continue;
    }
    out += line.raw;
  }
  return out;
}

/**
 * Divide o markdown em seções "## Título", ignorando blocos de código. Uma seção vai até o próximo
 * cabeçalho de nível 1 ou 2 (os de nível 3+ ficam dentro dela), a mesma regra do `stripSection`.
 */
function parseSections(markdown: string): Map<string, string> {
  const sections = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of tokenizeMarkdown(markdown)) {
    const h = line.heading;
    if (h && h.level <= 2) {
      current = null;
      if (h.level === 2 && h.title !== '') {
        current = [];
        if (!sections.has(h.title)) sections.set(h.title, current);
      }
      continue;
    }
    current?.push(line.raw.replace(/\r?\n$/, ''));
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
