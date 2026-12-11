import { createSystemQueue, enqueuePing } from './jobs/queues';

// Enfileira um system.ping na REDIS_URL do ambiente. O serviço jobs responde `pong` no log.
// Dev: `pnpm --filter api ping:remote`. Produção (dentro do container, compilado):
// `node dist/ping-remote.js` via `railway ssh` (docs/deploy.md). Nunca imprime a REDIS_URL.
async function main(): Promise<void> {
  const queue = createSystemQueue();
  try {
    const id = await enqueuePing(queue);
    console.log(`system.ping enfileirado (job #${id}). Confira "pong" no log do serviço jobs.`);
  } finally {
    await queue.close();
  }
}

main().catch((err: unknown) => {
  console.error(`ping:remote falhou: ${err instanceof Error ? err.message : 'erro desconhecido'}`);
  process.exit(1);
});
