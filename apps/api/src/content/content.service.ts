import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  CHALLENGE_SECTIONS,
  LESSON_SECTIONS,
  findSetextHeadings,
  RUBRIC_SECTIONS,
  VIDEO_GUIDE_SECTIONS,
  missingSections,
  questionFileSchema,
  trailManifestSchema,
  type QuestionFile,
  type TrailManifest,
} from '@cp/shared/content';
import { trailSlugSchema, type TrailSlug } from '@cp/shared/public-code';

export const CONTENT_ROOT = Symbol('CONTENT_ROOT');

const VIDEO_GUIDE_MAX_BYTES = 64 * 1024;

const EXPECTED_QUESTIONS = { total: 20, perModule: 10, EASY: 8, MEDIUM: 8, HARD: 4 };

export interface LoadedTrail {
  manifest: TrailManifest;
  /** key da aula -> markdown. Só as aulas que já existem em disco. */
  lessons: Record<string, string>;
  /** key da aula -> markdown do guia do vídeo. Só as aulas com `video` cujo guia existe em disco. */
  videoGuides: Record<string, string>;
  questions: QuestionFile | null;
}

export interface LoadedChallenge {
  desafio: string;
  rubrica: string | null;
  /** nomes dos arquivos em amostras/ */
  amostras: string[];
}

export interface ContentCheckResult {
  slug: string;
  problems: string[];
}

/** Sobe a partir do cwd até achar a raiz do monorepo (pnpm-workspace.yaml) e usa `<raiz>/content`. */
function defaultContentRoot(): string {
  if (process.env.CONTENT_DIR) return resolve(process.env.CONTENT_DIR);
  let dir = process.cwd();
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return join(dir, 'content');
    const parent = dirname(dir);
    if (parent === dir) throw new Error('raiz do repositório não encontrada (defina CONTENT_DIR)');
    dir = parent;
  }
}

/**
 * Lê o catálogo `content/` (ADR 0009). Usa `node:fs`, por isso só existe na api.
 * Todo caminho é resolvido e conferido para nunca sair da raiz.
 */
@Injectable()
export class ContentService {
  private readonly root: string;

  constructor(@Optional() @Inject(CONTENT_ROOT) root?: string) {
    const resolved = resolve(root ?? defaultContentRoot());
    this.root = real(resolved) ?? resolved;
  }

  /**
   * Resolve `parts` dentro de `base` e recusa o que escapa dele, inclusive por symlink
   * (compara o `realpath`). Arquivo inexistente passa: quem chama trata como ausente.
   */
  private safe(base: string, ...parts: string[]): string {
    const full = resolve(base, ...parts);
    if (!inside(base, full)) throw new Error('caminho fora da raiz de conteúdo');
    const realFull = real(full);
    const realBase = real(base);
    if (realFull !== null && realBase !== null && !inside(realBase, realFull)) {
      throw new Error('caminho fora da raiz de conteúdo (symlink)');
    }
    return full;
  }

  private trailDir(slug: string): string {
    const parsed = trailSlugSchema.safeParse(slug);
    if (!parsed.success) throw new Error('trilha inválida');
    return this.safe(this.root, parsed.data);
  }

  private readText(path: string): string {
    return readFileSync(path, 'utf8');
  }

  private isFile(path: string): boolean {
    return existsSync(path) && statSync(path).isFile();
  }

  /** Texto do guia, `null` se ausente, ou `{ problem }` se ilegível/fora da raiz/maior que o limite. Nunca lança. */
  private readGuide(dir: string, guide: string): string | null | { problem: string } {
    try {
      const file = this.safe(dir, guide);
      if (!this.isFile(file)) return null;
      if (statSync(file).size > VIDEO_GUIDE_MAX_BYTES) {
        return { problem: `${guide}: guia do vídeo maior que 64 KiB` };
      }
      return this.readText(file);
    } catch (err) {
      return { problem: `${guide}: guia do vídeo ilegível: ${describe(err)}` };
    }
  }

  private tryReadGuide(dir: string, guide: string): string | null {
    const r = this.readGuide(dir, guide);
    return typeof r === 'string' ? r : null;
  }

  listTrailSlugs(): TrailSlug[] {
    if (!existsSync(this.root)) return [];
    return readdirSync(this.root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .flatMap((d) => {
        const p = trailSlugSchema.safeParse(d.name);
        return p.success ? [p.data] : [];
      });
  }

  loadTrail(slug: TrailSlug): LoadedTrail {
    const dir = this.trailDir(slug);
    const manifest = trailManifestSchema.parse(
      JSON.parse(this.readText(this.safe(dir, 'trail.json'))),
    );
    if (manifest.slug !== slug) throw new Error('trail.json: slug diferente do nome da pasta');
    const lessons: Record<string, string> = {};
    const videoGuides: Record<string, string> = {};
    for (const lesson of manifest.modules.flatMap((m) => m.lessons)) {
      const file = this.safe(dir, lesson.file);
      if (this.isFile(file)) lessons[lesson.key] = this.readText(file);
      if (lesson.video) {
        // guia é opcional: ilegível, fora da raiz ou grande demais fica de fora (a aula vem sem vídeo)
        const text = this.tryReadGuide(dir, lesson.video.guide);
        if (typeof text === 'string') videoGuides[lesson.key] = text;
      }
    }
    const questionsPath = this.safe(dir, 'questoes.json');
    const questions = this.isFile(questionsPath)
      ? questionFileSchema.parse(JSON.parse(this.readText(questionsPath)))
      : null;
    return { manifest, lessons, videoGuides, questions };
  }

  loadChallenge(slug: TrailSlug): LoadedChallenge {
    const dir = this.trailDir(slug);
    const rubricPath = this.safe(dir, 'rubrica.md');
    return {
      desafio: this.readText(this.safe(dir, 'desafio.md')),
      rubrica: this.isFile(rubricPath) ? this.readText(rubricPath) : null,
      amostras: this.listSamples(slug),
    };
  }

  /** Nomes dos arquivos em `amostras/` (sem dotfiles), ordenados. */
  listSamples(slug: TrailSlug): string[] {
    const samplesDir = this.safe(this.trailDir(slug), 'amostras');
    if (!existsSync(samplesDir)) return [];
    return readdirSync(samplesDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
  }

  /** Caminho de uma amostra para download. Só aceita nome presente na lista de `listSamples`. */
  samplePath(slug: TrailSlug, name: string): string {
    const dir = this.trailDir(slug);
    if (!this.listSamples(slug).includes(name)) throw new Error('amostra inexistente');
    return this.safe(this.safe(dir, 'amostras'), name);
  }

  /**
   * Valida o catálogo. Sem `requireComplete`, aula/questões/rubrica ainda não escritas passam,
   * mas o que existe precisa estar correto. Com `requireComplete`, tudo precisa existir.
   */
  checkContent(o: { requireComplete: boolean; trail?: string }): ContentCheckResult[] {
    const slugs = o.trail ? [o.trail] : this.listTrailSlugs();
    return slugs.map((slug) => ({ slug, problems: this.checkTrail(slug, o.requireComplete) }));
  }

  private checkTrail(slug: string, requireComplete: boolean): string[] {
    let dir: string;
    try {
      dir = this.trailDir(slug);
    } catch (err) {
      return [`trilha inválida (${slug}): ${describe(err)}`];
    }
    try {
      return this.checkTrailIn(dir, slug, requireComplete);
    } catch (err) {
      // symlink ou caminho que escapa de content/
      return [`${describe(err)}`];
    }
  }

  private checkTrailIn(dir: string, slug: string, requireComplete: boolean): string[] {
    const problems: string[] = [];

    // trail.json
    let manifest: TrailManifest | null = null;
    try {
      manifest = trailManifestSchema.parse(JSON.parse(this.readText(this.safe(dir, 'trail.json'))));
      if (manifest.slug !== slug) problems.push(`trail.json: slug "${manifest.slug}" diferente da pasta`);
      const keys = manifest.modules.flatMap((m) => m.lessons.map((l) => l.key));
      if (new Set(keys).size !== keys.length) problems.push('trail.json: chaves de aula repetidas');
    } catch (err) {
      problems.push(`trail.json: ${describe(err)}`);
    }

    // desafio.md
    try {
      const miss = missingSections(this.readText(this.safe(dir, 'desafio.md')), CHALLENGE_SECTIONS);
      if (miss.length) problems.push(`desafio.md: faltam as seções ${miss.join(', ')}`);
    } catch {
      problems.push('desafio.md: arquivo ausente');
    }

    // aulas
    for (const lesson of manifest?.modules.flatMap((m) => m.lessons) ?? []) {
      const file = this.safe(dir, lesson.file);
      if (!this.isFile(file)) {
        if (requireComplete) problems.push(`${lesson.file}: aula não escrita`);
        continue;
      }
      const text = this.readText(file);
      const miss = missingSections(text, LESSON_SECTIONS);
      if (miss.length) problems.push(`${lesson.file}: faltam as seções ${miss.join(', ')}`);
      for (const h of findSetextHeadings(text)) problems.push(setextProblem(lesson.file, h));
    }

    // guias dos vídeos de apoio
    for (const lesson of manifest?.modules.flatMap((m) => m.lessons) ?? []) {
      if (!lesson.video) continue;
      const guide = lesson.video.guide;
      const text = this.readGuide(dir, guide);
      if (text === null) {
        problems.push(`${guide}: guia do vídeo ausente`);
      } else if (typeof text !== 'string') {
        problems.push(text.problem);
      } else {
        const miss = missingSections(text, VIDEO_GUIDE_SECTIONS);
        if (miss.length) problems.push(`${guide}: faltam as seções ${miss.join(', ')}`);
        for (const h of findSetextHeadings(text)) problems.push(setextProblem(guide, h));
      }
      if (requireComplete && !lesson.video.reviewed) {
        problems.push(`trail.json: ${lesson.key} tem vídeo sem revisão humana (reviewed: false)`);
      }
    }

    // rubrica.md
    const rubricPath = this.safe(dir, 'rubrica.md');
    if (this.isFile(rubricPath)) {
      const miss = missingSections(this.readText(rubricPath), RUBRIC_SECTIONS);
      if (miss.length) problems.push(`rubrica.md: faltam as seções ${miss.join(', ')}`);
    } else if (requireComplete) {
      problems.push('rubrica.md: arquivo ausente');
    }

    // questoes.json
    const questionsPath = this.safe(dir, 'questoes.json');
    if (!this.isFile(questionsPath)) {
      if (requireComplete) problems.push('questoes.json: arquivo ausente');
    } else {
      problems.push(...this.checkQuestions(questionsPath, manifest, requireComplete));
    }
    return problems;
  }

  private checkQuestions(path: string, manifest: TrailManifest | null, requireComplete: boolean): string[] {
    const problems: string[] = [];
    let file: QuestionFile;
    try {
      file = questionFileSchema.parse(JSON.parse(this.readText(path)));
    } catch (err) {
      return [`questoes.json: ${describe(err)}`];
    }
    const keys = file.questions.map((q) => q.key);
    if (new Set(keys).size !== keys.length) problems.push('questoes.json: chaves repetidas');
    const moduleKeys = new Set(manifest?.modules.map((m) => m.key));
    for (const q of file.questions) {
      if (manifest && !moduleKeys.has(q.moduleKey)) {
        problems.push(`questoes.json: ${q.key} aponta para módulo inexistente "${q.moduleKey}"`);
      }
    }
    if (requireComplete) {
      const count = (f: (q: QuestionFile['questions'][number]) => boolean) =>
        file.questions.filter(f).length;
      if (file.questions.length !== EXPECTED_QUESTIONS.total) {
        problems.push(`questoes.json: esperadas ${EXPECTED_QUESTIONS.total} questões, há ${file.questions.length}`);
      }
      for (const d of ['EASY', 'MEDIUM', 'HARD'] as const) {
        const n = count((q) => q.difficulty === d);
        if (n !== EXPECTED_QUESTIONS[d]) problems.push(`questoes.json: esperadas ${EXPECTED_QUESTIONS[d]} ${d}, há ${n}`);
      }
      for (const m of manifest?.modules ?? []) {
        const n = count((q) => q.moduleKey === m.key);
        if (n !== EXPECTED_QUESTIONS.perModule) {
          problems.push(`questoes.json: esperadas ${EXPECTED_QUESTIONS.perModule} no módulo ${m.key}, há ${n}`);
        }
      }
      const pending = count((q) => !q.reviewed);
      if (pending) problems.push(`questoes.json: ${pending} questão(ões) sem revisão humana (reviewed: false)`);
    }
    return problems;
  }
}

function setextProblem(file: string, h: { line: number; text: string }): string {
  return `${file}:${h.line}: cabeçalho estilo Setext ("${h.text}" seguido de === ou ---) não é reconhecido no corte do "Resumo para a IA"; use "## ${h.text}"`;
}

function real(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null; // não existe (ou ELOOP): tratado como ausente
  }
}

function inside(base: string, target: string): boolean {
  const rel = relative(base, target);
  return !(rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel));
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.message.replaceAll(/\s+/g, ' ').slice(0, 300);
  return 'erro desconhecido';
}
