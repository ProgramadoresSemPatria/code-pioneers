// Lê o conteúdo REAL das trilhas (content/<slug>/) para o E2E da stack real: os testes seguem o que está
// no repositório em vez de copiar textos à mão. Só leitura.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';

// O Playwright carrega este arquivo como CommonJS (sem import.meta): sobe a partir do cwd até a raiz do
// monorepo, como o ContentService da api.
function findRepoRoot() {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error('raiz do repositório não encontrada a partir do cwd');
    dir = parent;
  }
}

const repoRoot = findRepoRoot();
const contentDir = join(repoRoot, 'content');

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** `trail.json` com os módulos e as aulas na ordem de exibição (por `position`). */
export function loadTrail(slug) {
  const trail = readJson(join(contentDir, slug, 'trail.json'));
  const modules = [...trail.modules]
    .sort((a, b) => a.position - b.position)
    .map((m) => ({
      key: m.key,
      title: m.title,
      lessons: m.lessons.map((l) => ({ key: l.key, title: l.title, type: l.type })),
    }));
  return { slug: trail.slug, name: trail.name, modules };
}

/** Só as questões que o seed carrega (`reviewed: true`), com o texto da alternativa certa. */
export function loadAnswerKey(slug) {
  const { questions } = readJson(join(contentDir, slug, 'questoes.json'));
  return questions
    .filter((q) => q.reviewed === true)
    .map((q) => ({ statement: q.statement, correctOption: q.options[q.answer] }));
}

/** Título do enunciado: a primeira linha `# ...` do `desafio.md`. */
export function challengeTitle(slug) {
  const md = readFileSync(join(contentDir, slug, 'desafio.md'), 'utf8');
  const line = md.split(/\r?\n/).find((l) => l.startsWith('# '));
  if (!line) throw new Error(`content/${slug}/desafio.md sem título "# ..."`);
  return line.slice(2).trim();
}

/** Nível que a IA mock devolve na checagem de entendimento (fixture da api). */
export function mockComprehensionLevel() {
  const fixture = readJson(
    join(repoRoot, 'apps', 'api', 'src', 'jobs', 'ai', 'fixtures', 'comprehension.json'),
  );
  return fixture.level;
}
