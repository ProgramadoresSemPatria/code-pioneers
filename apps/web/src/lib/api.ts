import type { z } from 'zod';
import { apiErrorSchema } from '@cp/shared/dto/auth';

export class ApiErrorWeb extends Error {
  readonly code: string;
  readonly status: number;
  /** Dados extras do erro (ex.: `remainingAttempts` no INVALID_RELEASE_CODE). */
  readonly details?: Record<string, string | number | boolean>;
  constructor(
    code: string,
    status: number,
    message?: string,
    details?: Record<string, string | number | boolean>,
  ) {
    super(message ?? code);
    this.name = 'ApiErrorWeb';
    this.code = code;
    this.status = status;
    if (details) this.details = details;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export async function api<T = unknown>(
  path: string,
  init: RequestInit & { schema?: z.ZodType<T> } = {},
): Promise<T> {
  const { schema, ...rest } = init;
  const headers = new Headers(rest.headers);
  if (typeof rest.body === 'string' && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch('/api' + path, { ...rest, headers, credentials: 'include' });
  } catch {
    throw new ApiErrorWeb('NETWORK', 0);
  }

  const text = await res.text();

  if (!res.ok) {
    const parsed = apiErrorSchema.safeParse(parseJson(text));
    if (parsed.success) {
      // A message é só para debug; a UI mapeia por `code`.
      throw new ApiErrorWeb(
        parsed.data.error.code,
        res.status,
        parsed.data.error.message,
        parsed.data.error.details,
      );
    }
    throw new ApiErrorWeb(`HTTP_${res.status}`, res.status);
  }

  let data: unknown;
  if (text !== '') {
    try {
      data = JSON.parse(text);
    } catch {
      // 2xx com corpo que não é JSON (ex.: HTML de proxy): não finge sucesso.
      throw new ApiErrorWeb('INVALID_RESPONSE', res.status);
    }
  }
  if (!schema) return data as T;
  const result = schema.safeParse(data);
  if (!result.success) throw new ApiErrorWeb('INVALID_RESPONSE', res.status);
  return result.data;
}
