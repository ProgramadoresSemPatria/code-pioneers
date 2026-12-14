import { MAX_FILE_BYTES } from '@cp/shared/repo';

export interface RepoRef {
  owner: string;
  repo: string;
}

/** Falha do GitHub que não é "repositório inexistente/privado" (limite de taxa, 5xx, rede, resposta estranha). */
export class GithubError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GithubError';
  }
}

const SHA = /^[0-9a-f]{40}$/;
const TIMEOUT_MS = 10_000;
const MAX_JSON_BYTES = 5_000_000;

/**
 * Leitura do GitHub (só GET, só leitura). Tudo pelo `commitSha`, nunca por branch.
 * Nunca registra nem devolve o token ou o conteúdo dos arquivos nas mensagens de erro.
 */
export class GithubClient {
  constructor(
    private readonly token: string | undefined = process.env.GITHUB_TOKEN || undefined,
    private readonly baseUrl: string = process.env.GITHUB_API_URL ?? 'https://api.github.com',
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  /** `null` = privado ou inexistente. */
  async headCommit(o: RepoRef): Promise<{ sha: string; defaultBranch: string } | null> {
    const meta = await this.getJson(`/repos/${enc(o.owner)}/${enc(o.repo)}`, true);
    if (meta === null) return null;
    const m = meta as { private?: unknown; default_branch?: unknown };
    // com token, repositório privado do próprio dono responderia 200: continua sendo "privado"
    if (m.private !== false || typeof m.default_branch !== 'string' || m.default_branch === '') {
      return m.private === true ? null : fail('resposta inesperada do GitHub');
    }
    const commit = await this.getJson(`/repos/${enc(o.owner)}/${enc(o.repo)}/commits/${enc(m.default_branch)}`, true);
    const sha = (commit as { sha?: unknown } | null)?.sha;
    if (typeof sha !== 'string' || !SHA.test(sha)) return fail('commit inesperado do GitHub');
    return { sha, defaultBranch: m.default_branch };
  }

  async tree(o: RepoRef, sha: string): Promise<{ path: string; size: number }[]> {
    assertSha(sha);
    const data = (await this.getJson(`/repos/${enc(o.owner)}/${enc(o.repo)}/git/trees/${sha}?recursive=1`, false)) as {
      tree?: unknown;
      truncated?: unknown;
    };
    if (!Array.isArray(data.tree)) return fail('árvore inesperada do GitHub');
    // árvore parcial (>100k itens) pode perder README e manifestos: melhor falhar do que dar nota sem eles
    if (data.truncated === true) return fail('repositório grande demais para a correção');
    const out: { path: string; size: number }[] = [];
    for (const e of data.tree as { type?: unknown; path?: unknown; size?: unknown }[]) {
      if (e.type === 'blob' && typeof e.path === 'string' && typeof e.size === 'number') {
        out.push({ path: e.path, size: e.size });
      }
    }
    return out;
  }

  async file(o: RepoRef, sha: string, path: string): Promise<string> {
    assertSha(sha);
    const segments = path.split('/');
    if (segments.some((s) => s === '' || s === '.' || s === '..')) return fail('caminho inválido');
    const url = `/repos/${enc(o.owner)}/${enc(o.repo)}/contents/${segments.map(enc).join('/')}?ref=${sha}`;
    const res = await this.get(url, 'application/vnd.github.raw+json');
    if (res.status !== 200) return reject(res);
    return readCapped(res, MAX_FILE_BYTES);
  }

  private async getJson(path: string, nullOn404: boolean): Promise<unknown> {
    const res = await this.get(path, 'application/vnd.github+json');
    if (res.status === 404 && nullOn404) {
      await res.body?.cancel().catch(() => undefined);
      return null;
    }
    if (res.status !== 200) return reject(res);
    try {
      return JSON.parse(await readCapped(res, MAX_JSON_BYTES)) as unknown;
    } catch (e) {
      return e instanceof GithubError ? fail(e.message) : fail('JSON inválido do GitHub');
    }
  }

  private async get(path: string, accept: string): Promise<Response> {
    const headers: Record<string, string> = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    try {
      // redirect manual: um 3xx inesperado é falha, nunca um segundo pedido (nem com o token) para outro destino
      return await this.fetchImpl(`${this.baseUrl.replace(/\/+$/, '')}${path}`, {
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // a mensagem original pode citar a URL; não repassamos
      return fail('falha de rede ao falar com o GitHub');
    }
  }
}

const enc = encodeURIComponent;

function fail(message: string): never {
  throw new GithubError(message);
}

/** Resposta que não é 200 (inclusive 3xx): solta o socket antes de falhar. */
async function reject(res: Response): Promise<never> {
  await res.body?.cancel().catch(() => undefined);
  return fail(`GitHub respondeu ${res.status}`);
}

function assertSha(sha: string): void {
  if (!SHA.test(sha)) fail('commitSha inválido');
}

/** Lê o corpo até `max` bytes; passou disso, falha sem guardar o excesso. */
async function readCapped(res: Response, max: number): Promise<string> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => undefined);
    return fail('resposta grande demais');
  }
  const reader = res.body?.getReader() as ReadableStreamDefaultReader<Uint8Array> | undefined;
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        return fail('resposta grande demais');
      }
      chunks.push(value);
    }
  } catch (e) {
    // reset/timeout no meio do corpo: mesmo contrato da classe, sem repassar a mensagem original
    return e instanceof GithubError ? fail(e.message) : fail('falha ao ler a resposta do GitHub');
  }
  return Buffer.concat(chunks).toString('utf8');
}
