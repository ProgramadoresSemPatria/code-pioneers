import { describe, expect, it } from 'vitest';
import { GithubClient, GithubError } from './github.client';

const SHA = 'c'.repeat(40);
const O = { owner: 'aluno', repo: 'projeto' };

type Reply = { status?: number; body?: string; stream?: ReadableStream<Uint8Array>; headers?: Record<string, string> };

/** fetch falso: responde pela primeira rota cujo pedaço de URL casar e guarda as chamadas. */
function fakeFetch(routes: Record<string, Reply | Error>) {
  const calls: { url: string; headers: Record<string, string>; redirect?: string }[] = [];
  const impl = ((url: string, init: { headers: Record<string, string>; redirect?: string }) => {
    calls.push({ url, headers: init.headers, redirect: init.redirect });
    const key = Object.keys(routes).find((k) => url.includes(k));
    const r = key ? routes[key]! : { status: 404 };
    if (r instanceof Error) return Promise.reject(r);
    return Promise.resolve(new Response(r.stream ?? r.body ?? '', { status: r.status ?? 200, headers: r.headers }));
  }) as unknown as typeof fetch;
  return { calls, impl };
}
const json = (v: unknown, status = 200): Reply => ({ status, body: JSON.stringify(v) });
const client = (impl: typeof fetch, token?: string) => new GithubClient(token, 'http://github.test', impl);

/** Corpo que avisa quando o cliente o cancela (soltar o socket) e, opcionalmente, falha no meio da leitura. */
function watchedBody(o: { failOnRead?: boolean } = {}) {
  const state = { cancelled: false };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (o.failOnRead) controller.error(new Error('connection reset'));
    },
    cancel() {
      state.cancelled = true;
    },
  });
  return { state, stream };
}

describe('GithubClient', () => {
  it('headCommit: repositório público → sha do commit e branch padrão', async () => {
    const { impl, calls } = fakeFetch({
      '/commits/main': json({ sha: SHA }),
      '/repos/aluno/projeto': json({ private: false, default_branch: 'main' }),
    });
    expect(await client(impl).headCommit(O)).toEqual({ sha: SHA, defaultBranch: 'main' });
    expect(calls[0]!.url).toBe('http://github.test/repos/aluno/projeto');
  });

  it('headCommit: 404 → null; privado com token (200 + private:true) → null', async () => {
    expect(await client(fakeFetch({}).impl).headCommit(O)).toBeNull();
    const priv = fakeFetch({ '/repos/aluno/projeto': json({ private: true, default_branch: 'main' }) });
    expect(await client(priv.impl, 'tok').headCommit(O)).toBeNull();
  });

  it.each([
    ['5xx', { '/repos/': { status: 500 } }],
    ['limite de taxa (403)', { '/repos/': { status: 403 } }],
    ['rede', { '/repos/': new Error('ECONNRESET http://github.test token=tok') }],
    ['JSON inválido', { '/repos/': { body: 'não é json' } }],
    ['sem branch padrão', { '/repos/': json({ private: false }) }],
    ['sha malformado', { '/commits/': json({ sha: 'xyz' }), '/repos/aluno/projeto': json({ private: false, default_branch: 'main' }) }],
  ] as const)('headCommit: %s → GithubError (não vira "privado") e sem vazar token', async (_n, routes) => {
    const err = await client(fakeFetch(routes as Record<string, Reply | Error>).impl, 'tok').headCommit(O).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GithubError);
    expect((err as Error).message).not.toMatch(/tok|ECONNRESET|github\.test/);
  });

  it('manda o token só no header Authorization e codifica owner, repo, branch e caminho', async () => {
    const { impl, calls } = fakeFetch({
      '/commits/': json({ sha: SHA }),
      '/repos/': json({ private: false, default_branch: 'feat/x y' }),
    });
    await client(impl, 'tok').headCommit({ owner: 'a b', repo: 'r?x' });
    expect(calls[0]!.url).toBe('http://github.test/repos/a%20b/r%3Fx');
    expect(calls[1]!.url).toBe('http://github.test/repos/a%20b/r%3Fx/commits/feat%2Fx%20y');
    expect(calls.every((c) => c.headers.Authorization === 'Bearer tok')).toBe(true);
    expect(calls.every((c) => !c.url.includes('tok'))).toBe(true);
    const noToken = fakeFetch({ '/repos/': json({ private: true }) });
    await client(noToken.impl).headCommit(O);
    expect(noToken.calls[0]!.headers.Authorization).toBeUndefined();
  });

  it('tree: pelo sha, só blobs; sha inválido é recusado antes de qualquer pedido', async () => {
    const { impl, calls } = fakeFetch({
      [`/git/trees/${SHA}`]: json({
        truncated: false,
        tree: [
          { type: 'blob', path: 'a.ts', size: 5 },
          { type: 'tree', path: 'src' },
          { type: 'commit', path: 'sub' },
        ],
      }),
    });
    expect(await client(impl).tree(O, SHA)).toEqual([{ path: 'a.ts', size: 5 }]);
    expect(calls[0]!.url).toContain(`/git/trees/${SHA}?recursive=1`);
    await expect(client(impl).tree(O, 'main')).rejects.toBeInstanceOf(GithubError);
    await expect(client(impl).tree(O, `${SHA}/../x`)).rejects.toBeInstanceOf(GithubError);
    expect(calls).toHaveLength(1);
  });

  it('tree: truncada → GithubError (não segue com árvore parcial)', async () => {
    const { impl } = fakeFetch({ [`/git/trees/${SHA}`]: json({ truncated: true, tree: [] }) });
    await expect(client(impl).tree(O, SHA)).rejects.toBeInstanceOf(GithubError);
  });

  it('file: lê pelo sha (ref), codifica cada segmento e recusa caminho com ..', async () => {
    const { impl, calls } = fakeFetch({ '/contents/': { body: 'conteúdo' } });
    expect(await client(impl).file(O, SHA, 'src/meu arquivo#1.ts')).toBe('conteúdo');
    expect(calls[0]!.url).toBe(`http://github.test/repos/aluno/projeto/contents/src/meu%20arquivo%231.ts?ref=${SHA}`);
    for (const bad of ['../x', 'a/../b', '/abs', 'a//b', '']) {
      await expect(client(impl).file(O, SHA, bad)).rejects.toBeInstanceOf(GithubError);
    }
    expect(calls).toHaveLength(1);
  });

  it('file: corpo acima de 40 KB (declarado ou não) → GithubError, e 404 também (não é "privado")', async () => {
    const big = 'x'.repeat(40_001);
    const declared = fakeFetch({ '/contents/': { body: 'x', headers: { 'content-length': '99999' } } });
    await expect(client(declared.impl).file(O, SHA, 'a.ts')).rejects.toBeInstanceOf(GithubError);
    await expect(client(fakeFetch({ '/contents/': { body: big } }).impl).file(O, SHA, 'a.ts')).rejects.toBeInstanceOf(GithubError);
    await expect(client(fakeFetch({}).impl).file(O, SHA, 'a.ts')).rejects.toBeInstanceOf(GithubError);
  });

  it('não segue redirect: pede redirect manual e trata 3xx como falha', async () => {
    const { impl, calls } = fakeFetch({
      '/contents/': { status: 302, headers: { location: 'https://evil.test/x' } },
    });
    await expect(client(impl, 'tok').file(O, SHA, 'a.ts')).rejects.toBeInstanceOf(GithubError);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.redirect).toBe('manual');
  });

  it('baseUrl com barra final não gera // na URL', async () => {
    const { impl, calls } = fakeFetch({ '/contents/': { body: 'ok' } });
    await new GithubClient(undefined, 'http://github.test///', impl).file(O, SHA, 'a.ts');
    expect(calls[0]!.url).toBe(`http://github.test/repos/aluno/projeto/contents/a.ts?ref=${SHA}`);
  });

  it('resposta não-200 cancela o corpo (não segura o socket) em file() e em chamadas JSON', async () => {
    const f = watchedBody();
    await expect(client(fakeFetch({ '/contents/': { status: 500, stream: f.stream } }).impl).file(O, SHA, 'a.ts')).rejects.toBeInstanceOf(
      GithubError,
    );
    expect(f.state.cancelled).toBe(true);
    const t = watchedBody();
    await expect(client(fakeFetch({ '/git/trees/': { status: 502, stream: t.stream } }).impl).tree(O, SHA)).rejects.toBeInstanceOf(
      GithubError,
    );
    expect(t.state.cancelled).toBe(true);
  });

  it('erro no meio do corpo vira GithubError, sem repassar a mensagem original', async () => {
    const { stream } = watchedBody({ failOnRead: true });
    const err = await client(fakeFetch({ '/contents/': { stream } }).impl)
      .file(O, SHA, 'a.ts')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GithubError);
    expect((err as Error).message).not.toContain('connection reset');
  });

  describe('cancel() que lança nunca vira erro cru', () => {
    /** Corpo cujo cancel() rejeita, como um socket que já caiu. */
    const brokenCancel = (): ReadableStream<Uint8Array> =>
      new ReadableStream<Uint8Array>({
        pull() {
          /* nunca entrega dados */
        },
        cancel() {
          throw new Error('socket já fechado');
        },
      });

    it('content-length acima do teto + cancel() que lança → GithubError', async () => {
      const route = { '/contents/': { stream: brokenCancel(), headers: { 'content-length': '99999' } } };
      const err = await client(fakeFetch(route).impl)
        .file(O, SHA, 'a.ts')
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(GithubError);
      expect((err as Error).message).not.toContain('socket já fechado');
    });

    it('404 em chamada JSON + cancel() que lança → continua null (repositório não encontrado)', async () => {
      const route = { '/repos/aluno/projeto': { status: 404, stream: brokenCancel() } };
      await expect(client(fakeFetch(route).impl).headCommit(O)).resolves.toBeNull();
    });

    it('não-200 + cancel() que lança → GithubError', async () => {
      const route = { '/contents/': { status: 500, stream: brokenCancel() } };
      await expect(client(fakeFetch(route).impl).file(O, SHA, 'a.ts')).rejects.toBeInstanceOf(GithubError);
    });
  });
});
