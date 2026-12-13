'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { z } from 'zod';
import { api, ApiErrorWeb } from '@/lib/api';

export function loginUrl(path: string): string {
  return '/login?next=' + encodeURIComponent(path);
}

/**
 * GET autenticado de uma tela. 401 redireciona ao login (voltando para a tela atual);
 * qualquer outro erro vai em `error`. `schema` precisa ter identidade estável (constante de módulo).
 */
export function useApiResource<T>(path: string, schema: z.ZodType<T>) {
  const router = useRouter();
  const pathname = usePathname();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiErrorWeb | Error | null>(null);

  useEffect(() => {
    let alive = true;
    api(path, { schema })
      .then((d) => alive && setData(d))
      .catch((err: unknown) => {
        if (!alive) return;
        if (err instanceof ApiErrorWeb && err.status === 401) router.replace(loginUrl(pathname));
        else setError(err instanceof Error ? err : new Error('unknown'));
      });
    return () => {
      alive = false;
    };
  }, [path, schema, router, pathname]);

  return { data, error };
}
