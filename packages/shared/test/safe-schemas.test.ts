import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpsUrl, tryParseUrl, webUrl } from '../src/safe-schemas';

/** Simula navegador sem URL.parse (Safari 17): subclasse de URL que esconde o estático. */
function stubUrlWithoutParse() {
  class NoParseURL extends URL {
    static parse = undefined as unknown as typeof URL.parse;
  }
  vi.stubGlobal('URL', NoParseURL);
}

afterEach(() => vi.unstubAllGlobals());

describe('tryParseUrl', () => {
  it('devolve a URL quando válida', () => {
    expect(tryParseUrl('https://exemplo.com/a?b=1')?.hostname).toBe('exemplo.com');
  });
  it('devolve null quando inválida', () => {
    expect(tryParseUrl('não é url')).toBeNull();
    expect(tryParseUrl('')).toBeNull();
  });
});

describe.each([
  ['com URL.parse', () => {}],
  ['sem URL.parse', stubUrlWithoutParse],
])('schemas %s', (_name, setup) => {
  it('httpsUrl aceita https e recusa o resto', () => {
    setup();
    expect(httpsUrl.safeParse('https://exemplo.com/x').success).toBe(true);
    expect(httpsUrl.safeParse('http://exemplo.com/x').success).toBe(false);
    expect(httpsUrl.safeParse('javascript:alert(1)').success).toBe(false);
    expect(httpsUrl.safeParse('data:text/html,<b>x</b>').success).toBe(false);
  });

  it('webUrl aceita https e http só em localhost/127.0.0.1', () => {
    setup();
    expect(webUrl.safeParse('https://exemplo.com/x').success).toBe(true);
    expect(webUrl.safeParse('http://localhost:3000/x').success).toBe(true);
    expect(webUrl.safeParse('http://127.0.0.1:3000/x').success).toBe(true);
    expect(webUrl.safeParse('http://exemplo.com/x').success).toBe(false);
  });

  it('webUrl recusa usuário/senha, javascript: e data:', () => {
    setup();
    expect(webUrl.safeParse('https://u:p@exemplo.com/x').success).toBe(false);
    expect(webUrl.safeParse('https://u@exemplo.com/x').success).toBe(false);
    expect(webUrl.safeParse('javascript:alert(1)').success).toBe(false);
    expect(webUrl.safeParse('data:text/html,<b>x</b>').success).toBe(false);
  });
});
