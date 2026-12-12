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

/**
 * Caracteres inseridos por um evento de input. Na primeira vez que o campo é visto
 * (`prevLen` indefinido) o conteúdo já existente não conta: usa-se `data` (o que foi
 * digitado) ou, sem ele, 0. Depois, vale a diferença positiva de tamanho.
 */
export function insertedChars(i: { prevLen: number | undefined; newLen: number; data?: string | null }): number {
  if (i.prevLen === undefined) return i.data ? i.data.length : 0;
  return Math.max(0, i.newLen - i.prevLen);
}

/**
 * Classifica o `inputType` de um evento de input. "paste" (colar/arrastar) tem evento
 * próprio; "other" (desfazer, refazer, substituição do corretor, yank) não é digitação e
 * não entra na janela de digitação rápida; o resto é digitação.
 */
export function inputKind(inputType: string | undefined): 'typing' | 'paste' | 'other' {
  switch (inputType) {
    case 'insertFromPaste':
    case 'insertFromDrop':
      return 'paste';
    case 'historyUndo':
    case 'historyRedo':
    case 'insertReplacementText':
    case 'insertFromYank':
      return 'other';
    default:
      return 'typing';
  }
}
