import { headers as requestHeaders } from 'next/headers';
import type { z } from 'zod';
import { apiErrorSchema } from '@cp/shared/dto/auth';
import { buildApiHeaders, resolveApiUrl } from './api-proxy';

export type ServerApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string };

// Só o necessário para o IP do cliente e o user-agent. Nada de cookie, host ou content-length.
const FORWARDED = ['x-real-ip', 'x-forwarded-for', 'user-agent', 'accept-language'] as const;

/**
 * GET da API a partir do servidor (páginas públicas, como /verify). Mesmo segredo e IP do cliente que o
 * proxy.ts envia (ADR 0020). O segredo nunca é logado nem sai do servidor; erros não carregam mensagem.
 */
export async function serverApi<T>(
  path: string,
  schema: z.ZodType<T>,
): Promise<ServerApiResult<T>> {
  const incoming = await requestHeaders();
  const picked = new Headers();
  for (const name of FORWARDED) {
    const v = incoming.get(name);
    if (v) picked.set(name, v);
  }
  picked.set('accept', 'application/json');
  const headers = buildApiHeaders(picked, process.env.PROXY_SHARED_SECRET);

  let res: Response;
  try {
    res = await fetch(`${resolveApiUrl(process.env.API_URL, process.env.VERCEL_ENV === 'production')}${path}`, {
      headers,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    return { ok: false, status: 0, code: 'NETWORK' };
  }

  let body: unknown;
  try {
    body = JSON.parse(await res.text());
  } catch {
    body = undefined;
  }

  if (!res.ok) {
    const parsed = apiErrorSchema.safeParse(body);
    return {
      ok: false,
      status: res.status,
      code: parsed.success ? parsed.data.error.code : `HTTP_${res.status}`,
    };
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { ok: false, status: res.status, code: 'INVALID_RESPONSE' };
  return { ok: true, data: parsed.data };
}
