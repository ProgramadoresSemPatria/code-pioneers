import { describe, expect, it, vi } from 'vitest';
import type { GithubClient } from '../../assessments/github.client';
import { downloadCodeSnapshot, MAX_FILES, MAX_TOTAL_BYTES, readCodeSnapshot } from './code-snapshot';

const SHA = '0123456789abcdef0123456789abcdef01234567';
const REPO = { owner: 'example', repo: 'practical-solution' };

describe('readCodeSnapshot', () => {
  it('aceita o formato válido com o mesmo sha', () => {
    const raw = { sha: SHA, files: [{ path: 'a.ts', content: 'x' }] };
    expect(readCodeSnapshot(raw, SHA)).toEqual(raw);
  });

  it('sha diferente, nulo ou formato inválido → null (trata como ausente)', () => {
    expect(readCodeSnapshot({ sha: 'outro', files: [] }, SHA)).toBeNull();
    expect(readCodeSnapshot(null, SHA)).toBeNull();
    expect(readCodeSnapshot(undefined, SHA)).toBeNull();
    expect(readCodeSnapshot({ sha: SHA }, SHA)).toBeNull();
    expect(readCodeSnapshot({ sha: SHA, files: [{ path: 1, content: 'x' }] }, SHA)).toBeNull();
    expect(readCodeSnapshot('texto', SHA)).toBeNull();
  });

  it('acima dos limites de arquivos ou de bytes → null', () => {
    const many = Array.from({ length: MAX_FILES + 1 }, (_, i) => ({ path: `f${i}.ts`, content: '' }));
    expect(readCodeSnapshot({ sha: SHA, files: many }, SHA)).toBeNull();
    const big = [{ path: 'a.ts', content: 'x'.repeat(MAX_TOTAL_BYTES + 1) }];
    expect(readCodeSnapshot({ sha: SHA, files: big }, SHA)).toBeNull();
  });
});

describe('readCodeSnapshot: caminhos e bytes', () => {
  const snap = (path: string) => ({ sha: SHA, files: [{ path, content: 'x' }] });

  it('rejeita caminho com controle, vazio, ".", ".." ou absoluto', () => {
    for (const bad of ['a\u0000b.ts', 'a\nb.ts', 'a//b.ts', './a.ts', 'a/../b.ts', '/etc/passwd', 'a/', '..']) {
      expect(readCodeSnapshot(snap(bad), SHA), bad).toBeNull();
    }
    expect(readCodeSnapshot(snap('src/a.ts'), SHA)).not.toBeNull();
  });

  it('conta os bytes do caminho no teto', () => {
    const path = 'p'.repeat(100);
    const content = 'x'.repeat(MAX_TOTAL_BYTES - 50);
    expect(readCodeSnapshot({ sha: SHA, files: [{ path, content }] }, SHA)).toBeNull();
    expect(readCodeSnapshot({ sha: SHA, files: [{ path: 'a', content: 'x'.repeat(MAX_TOTAL_BYTES - 1) }] }, SHA)).not.toBeNull();
  });
});

describe('downloadCodeSnapshot', () => {
  it('baixa pela seleção do selectFiles e respeita o teto de bytes', async () => {
    const github = {
      tree: vi.fn().mockResolvedValue([
        { path: 'src/a.ts', size: 10 },
        { path: 'src/b.ts', size: 10 },
      ]),
      file: vi
        .fn()
        .mockResolvedValueOnce('a'.repeat(50_000))
        .mockResolvedValueOnce('b'.repeat(50_000)),
    } as unknown as GithubClient;
    const snap = await downloadCodeSnapshot(github, REPO, SHA);
    expect(snap.sha).toBe(SHA);
    expect(snap.files).toHaveLength(1);
    expect(snap.files[0]?.path).toBe('src/a.ts');
  });

  it('o download conta o caminho no teto (mesma conta da leitura)', async () => {
    const github = {
      tree: vi.fn().mockResolvedValue([{ path: 'src/a.ts', size: 10 }]),
      file: vi.fn().mockResolvedValue('a'.repeat(MAX_TOTAL_BYTES - 3)),
    } as unknown as GithubClient;
    const snap = await downloadCodeSnapshot(github, REPO, SHA);
    expect(snap.files).toHaveLength(0);
    expect(readCodeSnapshot(snap, SHA)).not.toBeNull();
  });
});
