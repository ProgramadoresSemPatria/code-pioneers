const TAG_PATTERN = /<(\s*\/?\s*student_submission\b)/gi;

/**
 * Envolve o texto enviado pelo aluno em `<student_submission>…</student_submission>`,
 * neutralizando qualquer tentativa de abrir ou fechar a tag dentro do conteúdo (ADR 0004).
 */
export function wrapSubmission(text: string): string {
  const safe = text.replace(TAG_PATTERN, '&lt;$1');
  return `<student_submission>\n${safe}\n</student_submission>`;
}
