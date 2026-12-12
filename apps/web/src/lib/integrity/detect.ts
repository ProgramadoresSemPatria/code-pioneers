const LIMIT_CHARS = 200;
const WINDOW_MS = 1000;

/** ≥ 200 caracteres em menos de 1000 ms, sem colar/arrastar. */
export function isFastTyping(i: { insertedChars: number; elapsedMs: number; viaPaste: boolean }): boolean {
  return !i.viaPaste && i.insertedChars >= LIMIT_CHARS && i.elapsedMs < WINDOW_MS;
}

/** Janela deslizante de 1000 ms sobre as inserções de texto digitado. */
export class FastTypingWindow {
  private entries: { t: number; chars: number }[] = [];

  constructor(private readonly now: () => number = () => Date.now()) {}

  push(insertedChars: number, viaPaste: boolean): { chars: number; ms: number } | null {
    if (viaPaste || insertedChars <= 0) return null;
    const t = this.now();
    this.entries = this.entries.filter((e) => t - e.t < WINDOW_MS);
    this.entries.push({ t, chars: insertedChars });
    const chars = this.entries.reduce((s, e) => s + e.chars, 0);
    const ms = t - this.entries[0]!.t;
    if (isFastTyping({ insertedChars: chars, elapsedMs: ms, viaPaste: false })) {
      this.entries = [];
      return { chars, ms };
    }
    return null;
  }
}
