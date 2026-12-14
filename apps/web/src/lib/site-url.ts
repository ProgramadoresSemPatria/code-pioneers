/** URL pública do site para `metadataBase` (og:image absoluto). Só http/https; o resto vira undefined. */
export function siteUrl(raw: string | undefined): URL | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : undefined;
  } catch {
    return undefined;
  }
}
