import { describe, expect, it } from 'vitest';
import { FastTypingWindow, isFastTyping } from './detect';

describe('isFastTyping', () => {
  it('limites', () => {
    expect(isFastTyping({ insertedChars: 200, elapsedMs: 999, viaPaste: false })).toBe(true);
    expect(isFastTyping({ insertedChars: 200, elapsedMs: 999, viaPaste: true })).toBe(false);
    expect(isFastTyping({ insertedChars: 199, elapsedMs: 500, viaPaste: false })).toBe(false);
    expect(isFastTyping({ insertedChars: 300, elapsedMs: 1000, viaPaste: false })).toBe(false);
  });
});

describe('FastTypingWindow', () => {
  function clock() {
    let t = 0;
    return { now: () => t, set: (v: number) => (t = v) };
  }

  it('dispara no 4º push de 50 chars em 600 ms e zera a janela', () => {
    const c = clock();
    const w = new FastTypingWindow(c.now);
    const out = [0, 200, 400, 600].map((t) => {
      c.set(t);
      return w.push(50, false);
    });
    expect(out.slice(0, 3)).toEqual([null, null, null]);
    expect(out[3]).toEqual({ chars: 200, ms: 600 });
    c.set(700);
    expect(w.push(50, false)).toBeNull();
  });

  it('200 chars espalhados em 1200 ms nunca dispara', () => {
    const c = clock();
    const w = new FastTypingWindow(c.now);
    for (let t = 0; t <= 1200; t += 300) {
      c.set(t);
      expect(w.push(40, false)).toBeNull();
    }
  });

  it('paste não conta na janela', () => {
    const c = clock();
    const w = new FastTypingWindow(c.now);
    expect(w.push(500, true)).toBeNull();
    c.set(10);
    expect(w.push(50, false)).toBeNull();
  });
});
