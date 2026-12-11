export class PollTimeoutError extends Error {
  constructor(message = 'Tempo esgotado aguardando a resposta.') {
    super(message);
    this.name = 'PollTimeoutError';
  }
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException('Polling cancelado.', 'AbortError');
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(abortReason(signal));
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortReason(signal as AbortSignal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Chama `fn` imediatamente e depois a cada `intervalMs`, até `done` devolver true.
 * O prazo é medido pelo relógio (`Date.now()`): se faltar menos que `intervalMs`,
 * espera só o restante e rejeita sem chamar `fn` de novo. Erros de `fn` propagam.
 * Com `signal`: se já estiver abortado, rejeita sem chamar `fn`; abortar durante a
 * espera limpa o timer e rejeita na hora; abortar durante `fn` rejeita sem chamar
 * `done` nem `fn` de novo. Rejeita com `signal.reason` (se for Error) ou AbortError.
 */
export async function pollUntil<T>(
  fn: () => Promise<T>,
  done: (value: T) => boolean,
  o: { intervalMs?: number; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<T> {
  const intervalMs = o.intervalMs ?? 1500;
  const timeoutMs = o.timeoutMs ?? 90000;
  const { signal } = o;
  const deadline = Date.now() + timeoutMs;
  const check = () => {
    if (signal?.aborted) throw abortReason(signal);
  };

  check();
  let value = await fn();
  for (;;) {
    check();
    if (done(value)) return value;

    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new PollTimeoutError();

    await sleep(Math.min(intervalMs, remaining), signal);
    if (Date.now() >= deadline) throw new PollTimeoutError();

    value = await fn();
  }
}
