import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { userDtoSchema } from '@cp/shared/dto/auth';
import { api, ApiErrorWeb } from './api';

const fetchMock = vi.fn();
const fail = async (p: Promise<unknown>): Promise<ApiErrorWeb> => {
  try {
    await p;
  } catch (e) {
    return e as ApiErrorWeb;
  }
  throw new Error('não rejeitou');
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('api()', () => {
  it('prefixa /api no caminho', async () => {
    fetchMock.mockResolvedValue(json({}));
    await api('/auth/me');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/auth/me');
  });

  it('rejeita com ApiErrorWeb com o código da API', async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 'EMAIL_TAKEN', message: 'x' } }, 409));
    const err = await fail(api('/auth/register'));
    expect(err).toBeInstanceOf(ApiErrorWeb);
    expect(err.code).toBe('EMAIL_TAKEN');
    expect(err.status).toBe(409);
    expect(err.message).toBe('x');
  });

  it('envia credentials include', async () => {
    fetchMock.mockResolvedValue(json({ ok: 1 }));
    await api('/auth/me');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/me',
      expect.objectContaining({ credentials: 'include' }),
    );
  });

  it('põe content-type json com body string', async () => {
    fetchMock.mockResolvedValue(json({}));
    await api('/x', { method: 'POST', body: '{}' });
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(new Headers(init.headers).get('content-type')).toBe('application/json');
  });

  it('não sobrescreve content-type explícito', async () => {
    fetchMock.mockResolvedValue(json({}));
    await api('/x', { method: 'POST', body: 'a', headers: { 'Content-Type': 'text/plain' } });
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(new Headers(init.headers).get('content-type')).toBe('text/plain');
  });

  it('INVALID_RESPONSE quando o schema falha', async () => {
    fetchMock.mockResolvedValue(json({ id: 1 }));
    const err = await fail(api('/auth/me', { schema: userDtoSchema }));
    expect(err).toBeInstanceOf(ApiErrorWeb);
    expect(err.code).toBe('INVALID_RESPONSE');
    expect(err.status).toBe(200);
  });

  it('devolve o objeto parseado', async () => {
    const user = { id: 'u1', name: 'Ana', email: 'a@b.co', role: 'STUDENT' };
    fetchMock.mockResolvedValue(json(user));
    await expect(api('/auth/me', { schema: userDtoSchema })).resolves.toEqual(user);
  });

  it('204 devolve undefined', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(api('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('502 com HTML vira HTTP_502', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad Gateway</html>', { status: 502 }));
    const err = await fail(api('/x'));
    expect(err).toBeInstanceOf(ApiErrorWeb);
    expect(err.code).toBe('HTTP_502');
    expect(err.status).toBe(502);
  });

  it('fetch rejeitado vira NETWORK', async () => {
    fetchMock.mockRejectedValue(new TypeError('failed'));
    const err = await fail(api('/x'));
    expect(err).toBeInstanceOf(ApiErrorWeb);
    expect(err.code).toBe('NETWORK');
    expect(err.status).toBe(0);
  });

  it('2xx sem schema com corpo não vazio que não é JSON lança INVALID_RESPONSE', async () => {
    fetchMock.mockResolvedValue(new Response('<html>oi</html>', { status: 200 }));
    const err = await fail(api('/x'));
    expect(err.code).toBe('INVALID_RESPONSE');
    expect(err.status).toBe(200);
  });

  it('2xx sem schema com corpo vazio continua undefined', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(api('/x')).resolves.toBeUndefined();
  });
});

describe('api() com details no erro', () => {
  it('repassa details (remainingAttempts) para o ApiErrorWeb', async () => {
    fetchMock.mockResolvedValue(
      json(
        { error: { code: 'INVALID_RELEASE_CODE', message: 'x', details: { remainingAttempts: 3 } } },
        422,
      ),
    );
    const err = await fail(api('/certificates/release', { method: 'POST', body: '{}' }));
    expect(err.code).toBe('INVALID_RELEASE_CODE');
    expect(err.details).toEqual({ remainingAttempts: 3 });
  });

  it('sem details na resposta, details fica indefinido', async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 'EMAIL_TAKEN', message: 'x' } }, 409));
    const err = await fail(api('/auth/register'));
    expect(err.details).toBeUndefined();
  });

  it('o construtor aceita details como 4º argumento', () => {
    expect(new ApiErrorWeb('X', 422, 'm', { remainingAttempts: 1 }).details).toEqual({
      remainingAttempts: 1,
    });
  });
});
