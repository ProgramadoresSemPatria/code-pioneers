import { describe, expect, it } from 'vitest';
import { youtubeId } from '../src/youtube.ts';

const ID = 'dQw4w9WgXcQ';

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
  it('rejeita /shorts/', () => {
    expect(youtubeId(`https://www.youtube.com/shorts/${ID}`)).toBeNull();
  });
  it('rejeita credenciais e porta explícita', () => {
    expect(youtubeId(`https://evil.com@youtu.be/${ID}`)).toBeNull();
    expect(youtubeId(`https://user:pass@www.youtube.com/watch?v=${ID}`)).toBeNull();
    expect(youtubeId(`https://www.youtube.com:444/watch?v=${ID}`)).toBeNull();
  });
});
