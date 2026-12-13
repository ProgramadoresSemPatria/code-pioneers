import { describe, expect, it } from 'vitest';
import { buildCsp, generateNonce } from './csp';

const PROD =
  "default-src 'self'; script-src 'self' 'nonce-abc' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'";

describe('buildCsp', () => {
  it('produção: diretivas exatas, sem unsafe-eval', () => {
    expect(buildCsp({ nonce: 'abc', dev: false })).toBe(PROD);
    expect(buildCsp({ nonce: 'abc', dev: false })).not.toContain('unsafe-eval');
  });

  it('dev: acrescenta unsafe-eval só em script-src', () => {
    const csp = buildCsp({ nonce: 'abc', dev: true });
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic' 'unsafe-eval';");
    expect(csp.match(/unsafe-eval/g)).toHaveLength(1);
    expect(csp.replace(" 'unsafe-eval'", '')).toBe(PROD);
  });

  it('o nonce aparece em script-src', () => {
    const csp = buildCsp({ nonce: 'xyz123', dev: false });
    const script = csp.split('; ').find((d) => d.startsWith('script-src'));
    expect(script).toContain("'nonce-xyz123'");
  });
});

describe('generateNonce', () => {
  it('gera valores diferentes, em base64 sem caracteres inválidos', () => {
    const a = generateNonce();
    const b = generateNonce();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(a.length).toBeGreaterThanOrEqual(22);
  });
});
