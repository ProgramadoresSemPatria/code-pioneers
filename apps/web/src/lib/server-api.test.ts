import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const incoming = new Headers();
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(incoming) }));

import { serverApi } from './server-api';

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const schema = z.strictObject({ a: z.number() });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('API_URL', 'https://api.exemplo.com/');
  vi.stubEnv('PROXY_SHARED_SECRET', 's'.repeat(32));
  for (const k of [...incoming.keys()]) incoming.delete(k);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('serverApi', () => {
  it('chama API_URL + caminho com no-store e o segredo do proxy', async () => {
    incoming.set('x-real-ip', '203.0.113.9');
    incoming.set('cookie', 'cp_session=abc');
    incoming.set('x-proxy-auth', 'forjado');
    fetchMock.mockResolvedValue(json({ a: 1 }));
    await expect(serverApi('/verify/X', schema)).resolves.toEqual({ ok: true, data: { a: 1 } });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.exemplo.com/verify/X');
    expect(init.cache).toBe('no-store');
    const h = init.headers as Headers;
    expect(h.get('x-proxy-auth')).toBe('s'.repeat(32));
    expect(h.get('x-client-ip')).toBe('203.0.113.9');
    expect(h.get('cookie')).toBeNull();
  });

  it('sem segredo configurado, não envia x-proxy-auth nem x-client-ip', async () => {
    vi.stubEnv('PROXY_SHARED_SECRET', '');
    incoming.set('x-real-ip', '203.0.113.9');
    fetchMock.mockResolvedValue(json({ a: 1 }));
    await serverApi('/x', schema);
    const h = (fetchMock.mock.calls[0] as [string, RequestInit])[1].headers as Headers;
    expect(h.get('x-proxy-auth')).toBeNull();
    expect(h.get('x-client-ip')).toBeNull();
  });

  it('erro da API vira {ok:false,status,code}', async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 'NOT_FOUND', message: 'x' } }, 404));
    await expect(serverApi('/x', schema)).resolves.toEqual({ ok: false, status: 404, code: 'NOT_FOUND' });
  });

  it('erro sem corpo conhecido vira HTTP_<status>', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 502 }));
    await expect(serverApi('/x', schema)).resolves.toEqual({ ok: false, status: 502, code: 'HTTP_502' });
  });

  it('corpo fora do schema vira INVALID_RESPONSE', async () => {
    fetchMock.mockResolvedValue(json({ a: 'x' }));
    await expect(serverApi('/x', schema)).resolves.toMatchObject({ ok: false, code: 'INVALID_RESPONSE' });
  });

  it('falha de rede vira NETWORK, sem vazar a mensagem', async () => {
    fetchMock.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.1 s'.concat('s'.repeat(32))));
    const r = await serverApi('/x', schema);
    expect(r).toEqual({ ok: false, status: 0, code: 'NETWORK' });
  });

  it('envia um AbortSignal de timeout e o estouro vira NETWORK', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));
    await expect(serverApi('/x', schema)).resolves.toEqual({ ok: false, status: 0, code: 'NETWORK' });
    expect((fetchMock.mock.calls[0] as [string, RequestInit])[1].signal).toBeInstanceOf(AbortSignal);
  });

  it('o timeout é de 5 s', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout');
    fetchMock.mockResolvedValue(json({ a: 1 }));
    await serverApi('/x', schema);
    expect(spy).toHaveBeenCalledWith(5000);
    spy.mockRestore();
  });
});
