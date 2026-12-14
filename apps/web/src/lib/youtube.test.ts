import { describe, expect, it } from 'vitest';
import {
  YT_ORIGINS,
  createWatchTracker,
  embedUrl,
  parsePlayerMessage,
  supportEmbedUrl,
  youtubeId,
} from '@/lib/youtube';

const ID = 'dQw4w9WgXcQ';
const NOCOOKIE = 'https://www.youtube-nocookie.com';

describe('youtubeId', () => {
  it('extrai de watch, youtu.be e embed', () => {
    expect(youtubeId(`https://www.youtube.com/watch?v=${ID}`)).toBe(ID);
    expect(youtubeId(`https://youtu.be/${ID}?t=3`)).toBe(ID);
    expect(youtubeId(`https://www.youtube.com/embed/${ID}`)).toBe(ID);
    expect(youtubeId(`https://www.youtube-nocookie.com/embed/${ID}`)).toBe(ID);
  });
  it('rejeita hosts fora do YouTube e imitações', () => {
    expect(youtubeId(`https://evil.com/watch?v=${ID}`)).toBeNull();
    expect(youtubeId(`https://youtube.com.evil.com/watch?v=${ID}`)).toBeNull();
    expect(youtubeId(`https://evilyoutube.com/watch?v=${ID}`)).toBeNull();
    expect(youtubeId(`https://evil.com/embed/${ID}`)).toBeNull();
  });
  it('rejeita http, lixo e id inválido', () => {
    expect(youtubeId(`http://www.youtube.com/watch?v=${ID}`)).toBeNull();
    expect(youtubeId('não é url')).toBeNull();
    expect(youtubeId('https://www.youtube.com/watch?v=curto')).toBeNull();
    expect(youtubeId('https://www.youtube.com/watch')).toBeNull();
  });
});

describe('embedUrl', () => {
  it('monta a URL nocookie com origin codificada', () => {
    expect(embedUrl(ID, 'http://localhost:3000')).toBe(
      `${NOCOOKIE}/embed/${ID}?enablejsapi=1&origin=http%3A%2F%2Flocalhost%3A3000&rel=0`,
    );
  });
});

describe('parsePlayerMessage', () => {
  const info = (i: object) => JSON.stringify({ event: 'infoDelivery', info: i });
  it('aceita só origens do YouTube', () => {
    expect(YT_ORIGINS).toEqual([NOCOOKIE]);
    expect(parsePlayerMessage('https://www.youtube.com', info({ currentTime: 1 }))).toBeNull();
    expect(parsePlayerMessage('https://evil.com', info({ currentTime: 1 }))).toBeNull();
  });
  it('rejeita não-string e JSON inválido', () => {
    expect(parsePlayerMessage(NOCOOKIE, { event: 'infoDelivery' })).toBeNull();
    expect(parsePlayerMessage(NOCOOKIE, '{quebrado')).toBeNull();
    expect(parsePlayerMessage(NOCOOKIE, 'null')).toBeNull();
  });
  it('devolve parcial: só os campos presentes', () => {
    expect(parsePlayerMessage(NOCOOKIE, info({ currentTime: 4.5 }))).toEqual({ currentTime: 4.5 });
    expect(parsePlayerMessage(NOCOOKIE, info({ playerState: 1 }))).toEqual({ playing: true });
    expect(parsePlayerMessage(NOCOOKIE, info({ playerState: 2 }))).toEqual({ playing: false });
    expect(parsePlayerMessage(NOCOOKIE, info({ currentTime: 2, playerState: 1 }))).toEqual({
      currentTime: 2,
      playing: true,
    });
  });
  it('ignora mensagens sem dados úteis', () => {
    expect(parsePlayerMessage(NOCOOKIE, info({ volume: 5 }))).toBeNull();
    expect(parsePlayerMessage(NOCOOKIE, JSON.stringify({ event: 'onReady' }))).toBeNull();
    expect(parsePlayerMessage(NOCOOKIE, info({ currentTime: 'x' }))).toBeNull();
  });
  it('trata onStateChange', () => {
    expect(
      parsePlayerMessage(NOCOOKIE, JSON.stringify({ event: 'onStateChange', info: 1 })),
    ).toEqual({ playing: true });
    expect(
      parsePlayerMessage(NOCOOKIE, JSON.stringify({ event: 'onStateChange', info: 0 })),
    ).toEqual({ playing: false });
  });
});

describe('createWatchTracker', () => {
  it('soma avanços pequenos enquanto toca', () => {
    const t = createWatchTracker(0, 600);
    [0, 1, 2, 3].forEach((s) => t.update(s, true));
    expect(t.seconds()).toBe(3);
  });
  it('ignora pulos', () => {
    const t = createWatchTracker(0, 600);
    [0, 1, 2, 3].forEach((s) => t.update(s, true));
    t.update(300, true);
    expect(t.seconds()).toBe(3);
    t.update(301, true);
    expect(t.seconds()).toBe(4);
  });
  it('não soma pausado nem voltas', () => {
    const t = createWatchTracker(0, 600);
    t.update(0, true);
    t.update(1, false);
    t.update(2, false);
    expect(t.seconds()).toBe(0);
    t.update(1, true);
    expect(t.seconds()).toBe(0);
  });
  it('começa em initialSeconds e respeita durationSec', () => {
    const t = createWatchTracker(8, 10);
    expect(t.seconds()).toBe(8);
    [0, 2, 4, 6, 8].forEach((s) => t.update(s, true));
    expect(t.seconds()).toBe(10);
  });
  it('devolve inteiro', () => {
    const t = createWatchTracker(0, 600);
    t.update(0, true);
    t.update(1.6, true);
    expect(Number.isInteger(t.seconds())).toBe(true);
    expect(t.seconds()).toBe(1);
  });
});

describe('supportEmbedUrl', () => {
  it('usa youtube-nocookie, legendas em pt-BR e sem enablejsapi nem origin', () => {
    expect(supportEmbedUrl(ID)).toBe(
      `${NOCOOKIE}/embed/${ID}?rel=0&cc_load_policy=1&cc_lang_pref=pt&hl=pt-BR`,
    );
    expect(supportEmbedUrl(ID)).not.toContain('enablejsapi');
    expect(supportEmbedUrl(ID)).not.toContain('origin');
  });
});
