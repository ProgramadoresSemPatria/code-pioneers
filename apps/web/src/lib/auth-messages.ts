import { ApiErrorWeb } from '@/lib/api';

export type AuthMessage = { text: string; action?: { href: string; label: string } };

const CONECTAR = 'Não foi possível conectar. Tente de novo.';

/** Traduz um erro da API de autenticação em texto pt-BR (e, se couber, uma ação). */
export function authErrorMessage(e: unknown, opts: { notFound?: string } = {}): AuthMessage {
  if (e instanceof ApiErrorWeb) {
    if (e.code === 'EMAIL_TAKEN') {
      return { text: 'Este e-mail já tem conta.', action: { href: '/login', label: 'Entrar' } };
    }
    if (e.code === 'INVALID_CREDENTIALS') return { text: 'E-mail ou senha incorretos.' };
    if (e.code === 'INVALID_RECOVERY') {
      return { text: 'E-mail ou código de recuperação incorretos.' };
    }
    if (e.status === 404 && opts.notFound) return { text: opts.notFound };
    if (e.status === 429) {
      return { text: 'Muitas tentativas. Espere um minuto e tente de novo.' };
    }
  }
  return { text: CONECTAR };
}
