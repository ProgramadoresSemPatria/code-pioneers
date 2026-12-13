import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { generatedQuestionsSchema } from '@cp/shared/ai-schemas/questions';
import { questionFileSchema, type QuestionFile } from '@cp/shared/content';
import { trailSlugSchema } from '@cp/shared/public-code';
import { loadDevEnv } from '../src/common/load-dev-env';
import { ContentService } from '../src/content/content.service';
import { resolveAiMode, resolveAiProvider } from '../src/jobs/ai/ai-mode';
import { AiService } from '../src/jobs/ai/ai.service';

const EXPECTED_DISTRIBUTION = {
  total: 20,
  perModule: 10,
  EASY: 8,
  MEDIUM: 8,
  HARD: 4,
} as const;

export interface GenerateQuestionsOptions {
  trail: string;
  contentRoot?: string;
  ai?: AiService;
  /** Permite sobrescrever um questoes.json mesmo contendo questões com `reviewed: true`. */
  force?: boolean;
}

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

export async function generateQuestionsForTrail(
  options: GenerateQuestionsOptions,
): Promise<QuestionFile> {
  const parsedSlug = trailSlugSchema.safeParse(options.trail);
  if (!parsedSlug.success) {
    throw new Error(`trilha inválida: "${options.trail}"`);
  }
  const slug = parsedSlug.data;
  const contentRoot = resolve(options.contentRoot ?? defaultContentRoot());
  const content = new ContentService(contentRoot);
  const { manifest, lessons, questions: existing } = content.loadTrail(slug);

  if (!options.force && existing?.questions.some((q) => q.reviewed)) {
    throw new Error(
      `content/${slug}/questoes.json já contém questões com reviewed: true; use --force apenas após revisão humana.`,
    );
  }

  const lessonChunks = manifest.modules.flatMap((mod) =>
    mod.lessons.map((lesson) => {
      const body = lessons[lesson.key] ?? '(aula ainda em esboço)';
      return `### Módulo: ${mod.title} · Aula: ${lesson.title}\n${body}`;
    }),
  );

  const provider = resolveAiProvider(process.env);
  const ai =
    options.ai ??
    new AiService({
      mode: resolveAiMode(process.env),
      provider,
      model:
        process.env.AI_MODEL ?? (provider === 'gemini' ? 'gemini-flash-latest' : 'claude-opus-5-5'),
    });

  const { data } = await ai.run(
    'question-gen',
    {
      system: {
        trailName: manifest.name,
        moduleTitles: manifest.modules.map((m) => m.title).join(', '),
      },
      submission: lessonChunks.join('\n\n---\n\n'),
    },
    generatedQuestionsSchema,
  );

  const moduleKeyByTitle = new Map(
    manifest.modules.map((m) => [m.title.trim().toLowerCase(), m.key]),
  );

  const mapped: QuestionFile = questionFileSchema.parse({
    questions: data.questions.map((q, index) => {
      const moduleKey = moduleKeyByTitle.get(q.moduleTitle.trim().toLowerCase());
      if (!moduleKey) {
        throw new Error(`módulo desconhecido devolvido pela IA: "${q.moduleTitle}"`);
      }
      return {
        key: `q-${String(index + 1).padStart(2, '0')}`,
        moduleKey,
        difficulty: q.difficulty,
        statement: q.statement,
        options: q.options,
        answer: q.answer,
        source: 'AI' as const,
        reviewed: false,
      };
    }),
  });

  if (mapped.questions.length !== EXPECTED_DISTRIBUTION.total) {
    throw new Error(
      `esperadas ${EXPECTED_DISTRIBUTION.total} questões, IA devolveu ${mapped.questions.length}`,
    );
  }
  for (const difficulty of ['EASY', 'MEDIUM', 'HARD'] as const) {
    const count = mapped.questions.filter((q) => q.difficulty === difficulty).length;
    if (count !== EXPECTED_DISTRIBUTION[difficulty]) {
      throw new Error(
        `esperadas ${EXPECTED_DISTRIBUTION[difficulty]} questões ${difficulty}, IA devolveu ${count}`,
      );
    }
  }
  for (const mod of manifest.modules) {
    const count = mapped.questions.filter((q) => q.moduleKey === mod.key).length;
    if (count !== EXPECTED_DISTRIBUTION.perModule) {
      throw new Error(
        `esperadas ${EXPECTED_DISTRIBUTION.perModule} questões no módulo "${mod.key}", IA devolveu ${count}`,
      );
    }
  }

  const outPath = join(contentRoot, slug, 'questoes.json');
  writeFileSync(outPath, `${JSON.stringify(mapped, null, 2)}\n`, 'utf8');
  return mapped;
}

const isMain = typeof require !== 'undefined' && require.main === module;

if (isMain) {
  loadDevEnv();
  const { values } = parseArgs({
    options: {
      trail: { type: 'string' },
      force: { type: 'boolean', default: false },
    },
    strict: true,
  });

  if (!values.trail) {
    console.error('Uso: pnpm --filter api gen:questions --trail <slug> [--force]');
    process.exit(1);
  }

  generateQuestionsForTrail({ trail: values.trail, force: values.force })
    .then((file) => {
      console.log(
        `${file.questions.length} questões geradas em content/${values.trail}/questoes.json (source: AI, reviewed: false). Revise antes de marcar reviewed: true.`,
      );
    })
    .catch((err: unknown) => {
      console.error('gen:questions falhou:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
