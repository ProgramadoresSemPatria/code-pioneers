import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { requireProxySecret, resolveProxySecret } from './configure-app';

const SECRET = 'a'.repeat(32);

function run(secret: string, req: { method?: string; path?: string; headers?: Record<string, string> }) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const next = vi.fn();
  requireProxySecret(secret)(
    { method: 'GET', path: '/auth/me', headers: {}, ...req } as unknown as Request,
    { status } as unknown as Response,
    next as NextFunction,
  );
  return { status, json, next };
}

describe('requireProxySecret', () => {
  it('sem header: 403 PROXY_REQUIRED', () => {
    const r = run(SECRET, {});
    expect(r.status).toHaveBeenCalledWith(403);
    expect(r.json).toHaveBeenCalledWith({
      error: { code: 'PROXY_REQUIRED', message: 'Acesso permitido só pelo site.' },
    });
    expect(r.next).not.toHaveBeenCalled();
  });

  it('header errado: 403', () => {
    const r = run(SECRET, { headers: { 'x-proxy-auth': 'b'.repeat(32) } });
    expect(r.status).toHaveBeenCalledWith(403);
    expect(r.next).not.toHaveBeenCalled();
  });

  it('header de tamanho diferente: 403 sem lançar', () => {
    expect(run(SECRET, { headers: { 'x-proxy-auth': 'a' } }).status).toHaveBeenCalledWith(403);
    expect(run(SECRET, { headers: { 'x-proxy-auth': SECRET + 'a' } }).status).toHaveBeenCalledWith(403);
  });

  it('header certo: segue', () => {
    const r = run(SECRET, { headers: { 'x-proxy-auth': SECRET } });
    expect(r.next).toHaveBeenCalledOnce();
    expect(r.status).not.toHaveBeenCalled();
  });

  it('GET /health é liberado sem header; outros métodos em /health não', () => {
    expect(run(SECRET, { path: '/health' }).next).toHaveBeenCalledOnce();
    expect(run(SECRET, { method: 'POST', path: '/health' }).status).toHaveBeenCalledWith(403);
  });
});

describe('resolveProxySecret', () => {
  it('dev/test: ausente = desligado', () => {
    expect(resolveProxySecret({ NODE_ENV: 'test' })).toBeUndefined();
    expect(resolveProxySecret({ PROXY_SHARED_SECRET: '' })).toBeUndefined();
  });

  it('produção sem segredo ou curto: falha sem imprimir o valor', () => {
    expect(() => resolveProxySecret({ NODE_ENV: 'production' })).toThrow(/PROXY_SHARED_SECRET/);
    const short = 'curto-secreto-123';
    try {
      resolveProxySecret({ NODE_ENV: 'production', PROXY_SHARED_SECRET: short });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).toMatch(/32/);
      expect((e as Error).message).not.toContain(short);
    }
  });

  it('produção com 32+ caracteres: devolve o segredo', () => {
    expect(resolveProxySecret({ NODE_ENV: 'production', PROXY_SHARED_SECRET: SECRET })).toBe(SECRET);
  });

  it('produção recusa o segredo de teste do E2E (prefixo e2e-only-, sem diferenciar maiúsculas, após trim) sem ecoar o valor', () => {
    for (const bad of [
      'e2e-only-proxy-secret-not-a-credential-0123456789',
      '  E2E-Only-' + 'x'.repeat(40) + '\n',
    ]) {
      try {
        resolveProxySecret({ NODE_ENV: 'production', PROXY_SHARED_SECRET: bad });
        expect.unreachable();
      } catch (e) {
        expect((e as Error).message).toMatch(/PROXY_SHARED_SECRET.*teste/);
        expect((e as Error).message).not.toContain(bad.trim());
      }
    }
    // Fora de produção o segredo do E2E continua valendo.
    expect(resolveProxySecret({ PROXY_SHARED_SECRET: 'e2e-only-' + 'x'.repeat(40) })).toBeDefined();
  });

  it('aplica trim antes de validar o tamanho e de comparar', () => {
    expect(resolveProxySecret({ NODE_ENV: 'production', PROXY_SHARED_SECRET: `  ${SECRET}\n` })).toBe(SECRET);
    expect(() =>
      resolveProxySecret({ NODE_ENV: 'production', PROXY_SHARED_SECRET: ` ${'a'.repeat(31)}\n` }),
    ).toThrow(/32/);
    expect(resolveProxySecret({ PROXY_SHARED_SECRET: '   ' })).toBeUndefined();
    // O header do web (já com trim) bate com o segredo configurado com espaço sobrando.
    const secret = resolveProxySecret({ PROXY_SHARED_SECRET: `${SECRET}\n` })!;
    expect(run(secret, { headers: { 'x-proxy-auth': SECRET } }).next).toHaveBeenCalled();
  });

  it('fora de produção, segredo definido ainda liga o middleware', () => {
    expect(resolveProxySecret({ PROXY_SHARED_SECRET: 'x' })).toBe('x');
  });
});
