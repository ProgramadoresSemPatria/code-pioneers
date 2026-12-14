import { youtubeId } from '@cp/shared/youtube';

export { youtubeId };

// O iframe é sempre youtube-nocookie; nenhuma outra origem é aceita nas mensagens.
export const YT_ORIGINS: readonly string[] = ['https://www.youtube-nocookie.com'];

export function embedUrl(id: string, origin: string): string {
  return `https://www.youtube-nocookie.com/embed/${id}?enablejsapi=1&origin=${encodeURIComponent(origin)}&rel=0`;
}

/** Vídeo de apoio: sem API de player, sem origin, sem rastreio de progresso. */
export function supportEmbedUrl(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${id}?rel=0&cc_load_policy=1&cc_lang_pref=pt&hl=pt-BR`;
}

export type PlayerUpdate = { currentTime?: number; playing?: boolean };

/**
 * Mensagem parcial: devolve só os campos presentes (currentTime e/ou playing); o chamador
 * mantém o último valor conhecido de cada um. null se origem/formato/evento não servem.
 * `onStateChange` (info numérico) devolve só `playing`.
 */
export function parsePlayerMessage(origin: string, data: unknown): PlayerUpdate | null {
  if (!YT_ORIGINS.includes(origin) || typeof data !== 'string') return null;
  let msg: unknown;
  try {
    msg = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof msg !== 'object' || msg === null) return null;
  const { event, info } = msg as { event?: unknown; info?: unknown };
  if (event === 'onStateChange' && typeof info === 'number') return { playing: info === 1 };
  if (event !== 'infoDelivery' || typeof info !== 'object' || info === null) return null;
  const { currentTime, playerState } = info as { currentTime?: unknown; playerState?: unknown };
  const out: PlayerUpdate = {};
  if (typeof currentTime === 'number' && Number.isFinite(currentTime)) out.currentTime = currentTime;
  if (typeof playerState === 'number') out.playing = playerState === 1;
  return Object.keys(out).length ? out : null;
}

export function createWatchTracker(initialSeconds: number, durationSec: number) {
  let total = initialSeconds;
  let last: number | null = null;
  return {
    update(currentTime: number, playing: boolean): void {
      if (playing && last !== null) {
        const d = currentTime - last;
        if (d > 0 && d <= 2) total += d;
      }
      last = currentTime;
    },
    seconds(): number {
      return Math.min(Math.floor(total), durationSec);
    },
  };
}
