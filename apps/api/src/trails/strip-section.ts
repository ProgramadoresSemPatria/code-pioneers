const norm = (s: string): string => s.trim().replaceAll(/\s+/g, ' ').toLowerCase();

/**
 * Remove de um markdown a seção `title` (qualquer nível de cabeçalho), do cabeçalho até o próximo
 * cabeçalho de mesmo nível ou superior, ou até o fim. Título comparado sem caixa e sem espaços extras.
 * Linhas dentro de cercas ``` ou ~~~ (CommonMark: mesmo caractere, comprimento ≥ ao da abertura)
 * nunca contam como cabeçalho; dentro da seção cortada, elas são removidas junto.
 */
export function stripSection(markdown: string, title: string): string {
  const lines = markdown.split(/(?<=\n)/);
  const wanted = norm(title);
  const out: string[] = [];
  let skipLevel: number | null = null;
  let fence: { char: string; len: number } | null = null;
  for (const line of lines) {
    const f = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line.replace(/\r?\n$/, ''));
    if (fence) {
      if (f && f[1]![0] === fence.char && f[1]!.length >= fence.len && f[2]!.trim() === '') fence = null;
      if (skipLevel === null) out.push(line);
      continue;
    }
    if (f && !(f[1]![0] === '`' && f[2]!.includes('`'))) {
      fence = { char: f[1]![0]!, len: f[1]!.length };
      if (skipLevel === null) out.push(line);
      continue;
    }
    const m = /^(#{1,6})[ \t]+(.*?)[ \t#]*\r?\n?$/.exec(line);
    if (skipLevel !== null) {
      if (m && m[1]!.length <= skipLevel) skipLevel = null;
      else continue;
    }
    if (m && norm(m[2]!) === wanted) {
      skipLevel = m[1]!.length;
      continue;
    }
    out.push(line);
  }
  return out.join('');
}
