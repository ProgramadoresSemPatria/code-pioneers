import { createSystemQueue, enqueuePing } from './jobs/queues';

// Enfileira um system.ping na REDIS_URL do ambiente. O serviço jobs responde `pong` no log.
// Dev: `pnpm --filter api ping:remote`. Produção (dentro do container, compilado):
// `node dist/ping-remote.js` via `railway ssh` (docs/deploy.md). Nunca imprime a REDIS_URL.
// Se o Redis não responder em 10 s, falha e sai. Nesse caso não espera o queue.close(),
// que também ficaria esperando o Redis.
async function main(): Promise<void> {
  const queue = createSystemQueue();
  const id = await enqueuePing(queue);
  console.log(`system.ping enfileirado (job #${id}). Confira "pong" no log do serviço jobs.`);
  await queue.close();
}

main().catch((err: unknown) => {
  console.error(`ping:remote falhou: ${err instanceof Error ? err.message : 'erro desconhecido'}`);
  process.exit(1);
});
