import { describe, expect, it } from 'vitest';
import { siteUrl } from './site-url';

describe('siteUrl', () => {
  it('indefinida ou vazia => undefined', () => {
    expect(siteUrl(undefined)).toBeUndefined();
    expect(siteUrl('')).toBeUndefined();
  });
  it('URL http/https válida => URL', () => {
    expect(siteUrl('https://codepioneers.dev')?.href).toBe('https://codepioneers.dev/');
    expect(siteUrl('http://localhost:3000')?.origin).toBe('http://localhost:3000');
  });
  it('inválida ou com outro protocolo => undefined', () => {
    expect(siteUrl('nao e url')).toBeUndefined();
    expect(siteUrl('javascript:alert(1)')).toBeUndefined();
    expect(siteUrl('ftp://x.com')).toBeUndefined();
    expect(siteUrl('data:text/html,x')).toBeUndefined();
  });
});
