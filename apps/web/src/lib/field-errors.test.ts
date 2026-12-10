import { expect, it } from 'vitest';
import { z } from 'zod';
import { fieldErrors } from '@/lib/field-errors';

const schema = z.object({ a: z.string().min(2), b: z.string().min(2), c: z.string() });
const messages = { a: 'erro a', b: 'erro b' };

it('mapeia cada campo com problema para a sua mensagem', () => {
  const r = schema.safeParse({ a: 'x', b: 'y', c: 'ok' });
  if (r.success) throw new Error('esperava falha');
  expect(fieldErrors(r.error.issues, messages)).toEqual({ a: 'erro a', b: 'erro b' });
});

it('ignora campos sem mensagem e devolve vazio sem problemas', () => {
  const r = schema.safeParse({ a: 'ok', b: 'ok', c: 1 });
  if (r.success) throw new Error('esperava falha');
  expect(fieldErrors(r.error.issues, messages)).toEqual({});
  expect(fieldErrors([], messages)).toEqual({});
});

describe('firstInvalid', () => {
  it('devolve o primeiro campo, na ordem do formulário, que tem erro', async () => {
    const { firstInvalid } = await import('@/lib/field-errors');
    expect(firstInvalid({ password: 'x', email: 'y' }, ['name', 'email', 'password'])).toBe('email');
  });
  it('devolve undefined sem erros', async () => {
    const { firstInvalid } = await import('@/lib/field-errors');
    expect(firstInvalid({}, ['email'])).toBeUndefined();
  });
});
