'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { ApiErrorWeb } from '@/lib/api';
import { loginUrl } from '@/lib/useApiResource';

/** Devolve `true` (e redireciona ao login) quando o erro é um 401. */
export function useAuthRedirect(): (err: unknown) => boolean {
  const router = useRouter();
  const pathname = usePathname();
  return useCallback(
    (err: unknown) => {
      if (err instanceof ApiErrorWeb && err.status === 401) {
        router.replace(loginUrl(pathname));
        return true;
      }
      return false;
    },
    [router, pathname],
  );
}
