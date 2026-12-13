import { describe, expect, it } from 'vitest';
import { clientIp, hashIp } from './client-ip';

const withSecret = { PROXY_SHARED_SECRET: 'x'.repeat(32) } as NodeJS.ProcessEnv;
const req = (ip: string | undefined, header?: string | string[]) => ({
  ip,
  headers: header === undefined ? {} : { 'x-client-ip': header },
});

describe('clientIp', () => {
  it('com segredo e x-client-ip IPv4 válido: usa o header', () => {
    expect(clientIp(req('76.76.21.1', '203.0.113.7'), withSecret)).toBe('203.0.113.7');
  });

  it('com segredo e x-client-ip IPv6 válido: usa o header', () => {
    expect(clientIp(req('76.76.21.1', '2001:db8::1'), withSecret)).toBe('2001:db8::1');
  });

  it('ignora espaços nas pontas', () => {
    expect(clientIp(req('76.76.21.1', ' 203.0.113.7 '), withSecret)).toBe('203.0.113.7');
  });

  it('header inválido cai para req.ip', () => {
    for (const bad of ['abc', '999.1.1.1', '', "1.1.1.1'; DROP", '203.0.113.7:80']) {
      expect(clientIp(req('76.76.21.1', bad), withSecret)).toBe('76.76.21.1');
    }
  });

  it('valor múltiplo (lista ou header repetido) cai para req.ip', () => {
    expect(clientIp(req('76.76.21.1', '203.0.113.7, 198.51.100.1'), withSecret)).toBe('76.76.21.1');
    expect(clientIp(req('76.76.21.1', ['203.0.113.7', '198.51.100.1']), withSecret)).toBe('76.76.21.1');
  });

  it('sem header: req.ip', () => {
    expect(clientIp(req('76.76.21.1'), withSecret)).toBe('76.76.21.1');
  });

  it('sem segredo (dev/test) o x-client-ip é ignorado', () => {
    expect(clientIp(req('76.76.21.1', '203.0.113.7'), {} as NodeJS.ProcessEnv)).toBe('76.76.21.1');
    expect(clientIp(req('76.76.21.1', '203.0.113.7'), { PROXY_SHARED_SECRET: '  ' } as NodeJS.ProcessEnv)).toBe('76.76.21.1');
  });

  it('sem nenhum IP: "unknown"', () => {
    expect(clientIp(req(undefined), {} as NodeJS.ProcessEnv)).toBe('unknown');
  });
});

describe('hashIp', () => {
  const env = { IP_HASH_SALT: 'sal-de-teste' } as NodeJS.ProcessEnv;
  it('é determinístico, hexadecimal e não contém o IP', () => {
    const h = hashIp('203.0.113.7', env);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).toBe(hashIp('203.0.113.7', env));
    expect(h).not.toContain('203');
  });
  it('muda com o IP e com o sal', () => {
    expect(hashIp('203.0.113.8', env)).not.toBe(hashIp('203.0.113.7', env));
    expect(hashIp('203.0.113.7', { IP_HASH_SALT: 'outro' } as NodeJS.ProcessEnv)).not.toBe(hashIp('203.0.113.7', env));
  });
  it('em produção sem sal: lança', () => {
    expect(() => hashIp('1.1.1.1', { NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toThrow(/IP_HASH_SALT/);
  });
});
