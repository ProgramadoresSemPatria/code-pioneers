import { expect, it } from 'vitest';
import { ApiErrorWeb } from '@/lib/api';
import { authErrorMessage } from '@/lib/auth-messages';

const CONECTAR = 'Não foi possível conectar. Tente de novo.';

it('EMAIL_TAKEN oferece o link Entrar', () => {
  expect(authErrorMessage(new ApiErrorWeb('EMAIL_TAKEN', 409))).toEqual({
    text: 'Este e-mail já tem conta.',
    action: { href: '/login', label: 'Entrar' },
  });
});

it('INVALID_CREDENTIALS', () => {
  expect(authErrorMessage(new ApiErrorWeb('INVALID_CREDENTIALS', 401))).toEqual({
    text: 'E-mail ou senha incorretos.',
  });
});

it('429 pede para esperar', () => {
  expect(authErrorMessage(new ApiErrorWeb('RATE_LIMITED', 429))).toEqual({
    text: 'Muitas tentativas. Espere um minuto e tente de novo.',
  });
  expect(authErrorMessage(new ApiErrorWeb('HTTP_429', 429)).text).toContain('Muitas tentativas');
});

it('rede, 5xx e desconhecido caem na mensagem genérica', () => {
  expect(authErrorMessage(new ApiErrorWeb('NETWORK', 0))).toEqual({ text: CONECTAR });
  expect(authErrorMessage(new ApiErrorWeb('HTTP_502', 502))).toEqual({ text: CONECTAR });
  expect(authErrorMessage(new ApiErrorWeb('INVALID_RESPONSE', 201))).toEqual({ text: CONECTAR });
  expect(authErrorMessage(new Error('x'))).toEqual({ text: CONECTAR });
  expect(authErrorMessage('boom')).toEqual({ text: CONECTAR });
});

it('INVALID_RECOVERY (422)', () => {
  expect(authErrorMessage(new ApiErrorWeb('INVALID_RECOVERY', 422))).toEqual({
    text: 'E-mail ou código de recuperação incorretos.',
  });
});

it('404 só vira "não disponível" quando a tela pede (opção notFound)', () => {
  const text = 'Recuperação de senha ainda não está disponível.';
  expect(authErrorMessage(new ApiErrorWeb('HTTP_404', 404), { notFound: text })).toEqual({ text });
});

it('404 sem a opção (login/cadastro) continua na mensagem genérica', () => {
  expect(authErrorMessage(new ApiErrorWeb('HTTP_404', 404))).toEqual({ text: CONECTAR });
});
