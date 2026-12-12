// Funções puras sobre o repositório do aluno (ADR 0003). Sem rede nem disco.

const GITHUB_REPO_URL = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;

/** Só `https://github.com/{owner}/{repo}[.git][/]`. Qualquer outra forma devolve null. */
export function parseGithubUrl(url: string): { owner: string; repo: string } | null {
  if (typeof url !== 'string') return null;
  const m = url.match(GITHUB_REPO_URL);
  if (!m) return null;
  const [, owner, repo] = m as unknown as [string, string, string];
  if (repo === '.' || repo === '..' || repo === '.git') return null;
  return { owner, repo };
}

export const MAX_FILE_BYTES = 40_000;
const EXCLUDED_DIRS = new Set(['node_modules', 'dist', 'build', '.next', 'coverage', '.git']);
const LOCKFILES = new Set(['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock']);
const BINARY_EXT = new Set(
  (
    'png jpg jpeg gif svg ico pdf zip woff woff2 ttf mp4 mp3 ' +
    'webp bmp avif otf eot gz tgz tar 7z rar wasm mov avi webm wav ogg exe dll so dylib class jar bin'
  ).split(' '),
);
// Só na raiz do repositório.
const MANIFESTS = ['package.json', 'tsconfig.json', 'docker-compose.yml', 'prisma/schema.prisma'];

function eligible(path: string, size: number): boolean {
  if (!Number.isFinite(size) || size < 0 || size > MAX_FILE_BYTES) return false;
  if (path === '' || path.startsWith('/') || path.includes('\\') || /\p{C}/u.test(path)) return false;
  const parts = path.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return false;
  const name = parts[parts.length - 1]!;
  if (parts.slice(0, -1).some((d) => EXCLUDED_DIRS.has(d)) || LOCKFILES.has(name)) return false;
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  return !BINARY_EXT.has(ext);
}

/** 0 = README da raiz, 1..n = manifestos, n+1 = o resto. */
function rank(path: string): number {
  if (!path.includes('/') && /^readme/i.test(path)) return 0;
  const i = MANIFESTS.indexOf(path);
  return i === -1 ? MANIFESTS.length + 1 : i + 1;
}

const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Escolhe os arquivos que a IA vai ler: README, manifestos (na raiz) e o resto por tamanho crescente,
 * até `maxBytes` no total. Determinístico: o desempate é o caminho.
 */
export function selectFiles(tree: { path: string; size: number }[], maxBytes = 80_000): string[] {
  const unique = new Map<string, number>();
  for (const { path, size } of tree) if (eligible(path, size) && !unique.has(path)) unique.set(path, size);
  const rest = MANIFESTS.length + 1;
  const sorted = [...unique].sort(
    ([pa, sa], [pb, sb]) => rank(pa) - rank(pb) || (rank(pa) === rest ? sa - sb : 0) || byPath(pa, pb),
  );
  const out: string[] = [];
  let used = 0;
  for (const [path, size] of sorted) {
    if (used + size > maxBytes) continue;
    used += size;
    out.push(path);
  }
  return out;
}
