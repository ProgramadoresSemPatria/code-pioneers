import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Em dev, carrega `<raiz do repo>/.env` com o `process.loadEnvFile` nativo do Node.
 * Variável já definida no ambiente nunca é sobrescrita. Em produção não faz nada.
 * Este código só carrega o arquivo; ele não o lê nem o registra em log.
 */
export function loadDevEnv(o: { startDir?: string; nodeEnv?: string } = {}): void {
  if ((o.nodeEnv ?? process.env.NODE_ENV) === 'production') return;
  let dir = o.startDir ?? process.cwd();
  for (;;) {
    if (existsSync(join(dir, 'pnpm-workspace.yaml'))) {
      const file = join(dir, '.env');
      if (existsSync(file)) process.loadEnvFile(file);
      return;
    }
    const parent = dirname(dir);
    if (parent === dir) return;
    dir = parent;
  }
}
