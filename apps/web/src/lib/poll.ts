export class PollTimeoutError extends Error {
  constructor(message = 'Tempo esgotado aguardando a resposta.') {
    super(message);
    this.name = 'PollTimeoutError';
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Chama `fn` imediatamente e depois a cada `intervalMs`, até `done` devolver true.
 * O prazo é medido pelo relógio (`Date.now()`): se faltar menos que `intervalMs`,
 * espera só o restante e rejeita sem chamar `fn` de novo. Erros de `fn` propagam.
 */
export async function pollUntil<T>(
  fn: () => Promise<T>,
  done: (value: T) => boolean,
  o: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<T> {
  const intervalMs = o.intervalMs ?? 1500;
  const timeoutMs = o.timeoutMs ?? 90000;
  const deadline = Date.now() + timeoutMs;

  let value = await fn();
  for (;;) {
    if (done(value)) return value;

    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new PollTimeoutError();

    await sleep(Math.min(intervalMs, remaining));
    if (Date.now() >= deadline) throw new PollTimeoutError();

    value = await fn();
  }
}
