import 'reflect-metadata';
import { loadDevEnv } from './common/load-dev-env';
import { runSeed } from './seed/run-seed';

loadDevEnv();

runSeed({ adminConflict: 'warn' })
  .then(() => {
    console.log('db:seed concluído com sucesso.');
  })
  .catch((err: unknown) => {
    // Só a mensagem: nunca o objeto do erro (pode carregar DATABASE_URL ou senha do seed).
    console.error('db:seed falhou:', err instanceof Error ? err.message : 'erro desconhecido');
    process.exitCode = 1;
  });
