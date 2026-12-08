import { z } from 'zod';

/** URL absoluta, só https (recusa javascript:, http:, data: etc.). */
export const httpsUrl = z
  .url()
  .max(300)
  .refine((u) => URL.parse(u)?.protocol === 'https:', { message: 'use uma URL https' });

/**
 * Caminho relativo vindo de fora (ex.: IA): até 300 caracteres, sem `..`, sem caminho absoluto,
 * sem `\` e sem caracteres de controle ou de formato.
 */
export const safeRelativePath = z
  .string()
  .min(1)
  .max(300)
  .refine((p) => !/\p{C}/u.test(p), { message: 'caracteres de controle não são permitidos' })
  .refine((p) => !p.includes('\\') && !p.startsWith('/') && !/^[A-Za-z]:/.test(p), {
    message: 'use um caminho relativo com /',
  })
  .refine((p) => !p.split('/').includes('..'), { message: 'caminho não pode conter ..' });

/** URL do web: https, ou http apenas em localhost/127.0.0.1 (dev). Sem usuário/senha na URL. */
export const webUrl = z
  .url()
  .max(300)
  .refine(
    (u) => {
      const url = URL.parse(u);
      if (!url || url.username || url.password) return false;
      if (url.protocol === 'https:') return true;
      return url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
    },
    { message: 'use https (http só em localhost)' },
  );
