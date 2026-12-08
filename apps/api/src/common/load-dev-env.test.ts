import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadDevEnv } from './load-dev-env';

const dirs: string[] = [];
const touched = ['CP_T_NEW', 'CP_T_KEEP'];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  for (const k of touched) delete process.env[k];
});

function repo(envBody?: string): string {
  const root = mkdtempSync(join(tmpdir(), 'cp-env-'));
  dirs.push(root);
  writeFileSync(join(root, 'pnpm-workspace.yaml'), 'packages: []\n');
  if (envBody !== undefined) writeFileSync(join(root, '.env'), envBody);
  mkdirSync(join(root, 'apps/api'), { recursive: true });
  return join(root, 'apps/api');
}

describe('loadDevEnv', () => {
  it('carrega o .env da raiz do repo sem sobrescrever variável já definida', () => {
    process.env.CP_T_KEEP = 'do-ambiente';
    loadDevEnv({ startDir: repo('CP_T_NEW=do-arquivo\nCP_T_KEEP=do-arquivo\n') });
    expect(process.env.CP_T_NEW).toBe('do-arquivo');
    expect(process.env.CP_T_KEEP).toBe('do-ambiente');
  });

  it('sem .env não faz nada e não falha', () => {
    expect(() => loadDevEnv({ startDir: repo() })).not.toThrow();
  });

  it('em produção não carrega nada', () => {
    loadDevEnv({ startDir: repo('CP_T_NEW=x\n'), nodeEnv: 'production' });
    expect(process.env.CP_T_NEW).toBeUndefined();
  });
});
