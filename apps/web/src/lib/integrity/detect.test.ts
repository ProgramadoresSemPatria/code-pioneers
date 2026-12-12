import { describe, expect, it } from 'vitest';
import { FastTypingWindow, inputKind, insertedChars, isFastTyping } from './detect';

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

describe('insertedChars', () => {
  it('campo preenchido visto pela 1ª vez + 1 tecla = 1, sem fast_typing', () => {
    const n = insertedChars({ prevLen: undefined, newLen: 301, data: 'a' });
    expect(n).toBe(1);
    expect(new FastTypingWindow(() => 0).push(n, false)).toBeNull();
  });
  it('1ª vez sem data não conta o conteúdo existente', () => {
    expect(insertedChars({ prevLen: undefined, newLen: 300, data: null })).toBe(0);
  });
  it('depois da 1ª vez usa a diferença positiva', () => {
    expect(insertedChars({ prevLen: 10, newLen: 15 })).toBe(5);
    expect(insertedChars({ prevLen: 10, newLen: 8 })).toBe(0);
  });
});

describe('inputKind', () => {
  it('colar e arrastar são "paste"', () => {
    expect(inputKind('insertFromPaste')).toBe('paste');
    expect(inputKind('insertFromDrop')).toBe('paste');
  });
  it('desfazer, refazer e substituições do sistema não são digitação', () => {
    for (const t of ['historyUndo', 'historyRedo', 'insertReplacementText', 'insertFromYank']) {
      expect(inputKind(t)).toBe('other');
    }
  });
  it('digitação comum (ou tipo ausente) é "typing"', () => {
    expect(inputKind('insertText')).toBe('typing');
    expect(inputKind('insertCompositionText')).toBe('typing');
    expect(inputKind(undefined)).toBe('typing');
  });
});
