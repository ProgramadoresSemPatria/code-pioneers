// Puro (roda no navegador e na API): extrai o id de um vídeo do YouTube só de URLs https de hosts exatos.
const HOSTS = new Set([
  'www.youtube.com',
  'youtube.com',
  'm.youtube.com',
  'www.youtube-nocookie.com',
  'youtu.be',
]);
const ID_RE = /^[\w-]{11}$/;

/** Extrai o id de watch?v=, youtu.be/ ou /embed/. Só https e hosts exatos do YouTube; senão null. */
export function youtubeId(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !HOSTS.has(u.hostname)) return null;
  let id: string | null = null;
  if (u.hostname === 'youtu.be') id = u.pathname.slice(1);
  else if (u.pathname.startsWith('/embed/')) id = u.pathname.slice('/embed/'.length);
  else if (u.pathname === '/watch') id = u.searchParams.get('v');
  return id && ID_RE.test(id) ? id : null;
}
