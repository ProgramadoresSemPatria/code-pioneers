import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PollTimeoutError, pollUntil } from './poll';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('pollUntil()', () => {
  it('chama fn de novo a cada intervalo até done() ser verdadeiro', async () => {
    const values = ['a', 'a', 'b'];
    const fn = vi.fn(() => Promise.resolve(values.shift() as string));

    const promise = pollUntil(fn, (v) => v === 'b', { intervalMs: 1500, timeoutMs: 90000 });
    await vi.advanceTimersByTimeAsync(3000);

    await expect(promise).resolves.toBe('b');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('rejeita com PollTimeoutError quando done() nunca é verdadeiro', async () => {
    const fn = vi.fn(() => Promise.resolve('a'));
    const promise = pollUntil(fn, () => false);
    const assertion = expect(promise).rejects.toBeInstanceOf(PollTimeoutError);

    await vi.advanceTimersByTimeAsync(90000);

    await assertion;
  });

  it('usa o padrão de 1500 ms entre tentativas e 90000 ms de prazo', async () => {
    const fn = vi.fn(() => Promise.resolve('a'));
    const promise = pollUntil(fn, () => false);
    const assertion = expect(promise).rejects.toBeInstanceOf(PollTimeoutError);

    await vi.advanceTimersByTimeAsync(89999);
    expect(fn).toHaveBeenCalledTimes(60);
    await vi.advanceTimersByTimeAsync(1);

    await assertion;
    expect(fn).toHaveBeenCalledTimes(60);
  });

  it('não chama fn depois do prazo: espera só o tempo restante e rejeita', async () => {
    const fn = vi.fn(() => Promise.resolve('a'));
    const promise = pollUntil(fn, () => false, { intervalMs: 1500, timeoutMs: 2000 });
    const assertion = expect(promise).rejects.toBeInstanceOf(PollTimeoutError);

    await vi.advanceTimersByTimeAsync(1999);
    expect(fn).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);

    await assertion;
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('propaga erro de fn sem engolir nem tentar de novo', async () => {
    const fn = vi.fn(() => Promise.reject(new Error('falha de rede')));

    await expect(pollUntil(fn, () => true)).rejects.toThrow('falha de rede');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('a mensagem do timeout é em pt-BR', async () => {
    const promise = pollUntil(() => Promise.resolve('a'), () => false, { timeoutMs: 0 });
    const assertion = expect(promise).rejects.toThrow('Tempo esgotado aguardando a resposta.');

    await vi.advanceTimersByTimeAsync(0);

    await assertion;
  });
});
