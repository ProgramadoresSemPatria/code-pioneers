import { describe, expect, it } from 'vitest';
import { resolvePublicWebUrl } from './configure-app';

const prod = (v?: string): NodeJS.ProcessEnv => ({ NODE_ENV: 'production', PUBLIC_WEB_URL: v });

describe('resolvePublicWebUrl', () => {
  it('produção sem a variável, vazia ou só espaços → lança', () => {
    expect(() => resolvePublicWebUrl(prod())).toThrow(/PUBLIC_WEB_URL/);
    expect(() => resolvePublicWebUrl(prod(''))).toThrow(/PUBLIC_WEB_URL/);
    expect(() => resolvePublicWebUrl(prod('   '))).toThrow(/PUBLIC_WEB_URL/);
  });

  it('produção com http → lança, sem ecoar o valor', () => {
    const value = 'http://segredo.example.com';
    expect(() => resolvePublicWebUrl(prod(value))).toThrow(/https/);
    try {
      resolvePublicWebUrl(prod(value));
    } catch (e) {
      expect((e as Error).message).not.toContain('segredo');
    }
  });

  it('produção com https → devolve a URL', () => {
    expect(resolvePublicWebUrl(prod('https://cert.example'))).toBe('https://cert.example');
  });

  it('fora de produção, ausente ou vazia → http://localhost:3000', () => {
    expect(resolvePublicWebUrl({})).toBe('http://localhost:3000');
    expect(resolvePublicWebUrl({ NODE_ENV: 'development', PUBLIC_WEB_URL: '  ' })).toBe(
      'http://localhost:3000',
    );
    expect(resolvePublicWebUrl({ NODE_ENV: 'test', PUBLIC_WEB_URL: 'http://localhost:3100' })).toBe(
      'http://localhost:3100',
    );
  });

  it('remove barras finais e espaços nas pontas', () => {
    expect(resolvePublicWebUrl(prod('  https://cert.example///  '))).toBe('https://cert.example');
    expect(resolvePublicWebUrl({ PUBLIC_WEB_URL: 'http://localhost:3000/' })).toBe(
      'http://localhost:3000',
    );
  });

  it('produção: recusa host vazio, credenciais, query e hash, sem ecoar o valor', () => {
    for (const v of [
      'https://',
      'https://u:p@cert.example',
      'https://cert.example?x=1',
      'https://cert.example#a',
      'https://:@',
      'https://%%',
    ]) {
      expect(() => resolvePublicWebUrl(prod(v)), v).toThrow(/PUBLIC_WEB_URL/);
      try {
        resolvePublicWebUrl(prod(v));
      } catch (e) {
        expect((e as Error).message).not.toContain('cert.example');
      }
    }
  });

  it('produção: mantém o caminho sem barras finais e normaliza a origem', () => {
    expect(resolvePublicWebUrl(prod('https://cert.example/app/'))).toBe('https://cert.example/app');
    expect(resolvePublicWebUrl(prod('HTTPS://Cert.Example:8443/'))).toBe(
      'https://cert.example:8443',
    );
  });
});
