import { describe, expect, it } from 'vitest';
import { parseRedisUrl } from './queues';

describe('parseRedisUrl', () => {
  it('extrai host, porta, usuário, senha e db', () => {
    const c = parseRedisUrl('redis://usr:p%40ss@example.test:6380/2');
    expect(c).toMatchObject({
      host: 'example.test',
      port: 6380,
      username: 'usr',
      password: 'p@ss',
      db: 2,
      maxRetriesPerRequest: null,
    });
    expect(c.tls).toBeUndefined();
  });

  it('usa a porta 6379 por padrão', () => {
    expect(parseRedisUrl('redis://localhost').port).toBe(6379);
  });

  it('rediss: liga o TLS', () => {
    expect(parseRedisUrl('rediss://example.test:6380').tls).toEqual({});
  });

  it('recusa protocolo http:', () => {
    expect(() => parseRedisUrl('http://example.test:6379')).toThrow('REDIS_URL inválida (valor omitido)');
  });

  it('URL inválida não vaza a senha na mensagem', () => {
    const fake = 'redis://user:SENHA-FALSA-123@:::bad';
    let message = '';
    try {
      parseRedisUrl(fake);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toBe('REDIS_URL inválida (valor omitido)');
    expect(message).not.toContain('SENHA-FALSA-123');
  });
});
