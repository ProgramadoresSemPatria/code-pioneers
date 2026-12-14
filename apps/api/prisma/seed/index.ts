// `pnpm db:seed` (dev, via tsx). A lógica vive em src/seed/run-seed.ts para entrar no build
// (`pnpm seed:prod` roda dist/main-seed.js no pré-deploy). Os e2e importam `runSeed` daqui.
import { runSeed } from '../../src/seed/run-seed';

export { runSeed };
export type { SeedOptions } from '../../src/seed/run-seed';

const isMain = typeof require !== 'undefined' && require.main === module;

if (isMain) {
  runSeed()
    .then(() => {
      console.log('db:seed concluído com sucesso.');
    })
    .catch((err: unknown) => {
      console.error('db:seed falhou:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
