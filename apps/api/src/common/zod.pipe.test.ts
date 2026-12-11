import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from './errors';
import { ZodPipe } from './zod.pipe';

const schema = z.strictObject({ email: z.email(), password: z.string().min(8), nested: z.object({ n: z.number() }).optional() });

describe('ZodPipe', () => {
  it('devolve o dado parseado', () => {
    const out = new ZodPipe(schema).transform({ email: 'a@b.co', password: '12345678' });
    expect(out).toEqual({ email: 'a@b.co', password: '12345678' });
  });

  it('400 VALIDATION_ERROR citando os campos e nunca os valores', () => {
    try {
      new ZodPipe(schema).transform({ email: 'nao-e-email', password: 'segredo', nested: { n: 'x' } });
      throw new Error('deveria lançar');
    } catch (e) {
      expect(e).toBeInstanceOf(AppError);
      const err = e as AppError;
      expect(err.getStatus()).toBe(400);
      expect(err.code).toBe('VALIDATION_ERROR');
      const msg = (err.getResponse() as { message: string }).message;
      expect(msg).toContain('email');
      expect(msg).toContain('password');
      expect(msg).toContain('nested.n');
      expect(msg).not.toContain('segredo');
      expect(msg).not.toContain('nao-e-email');
    }
  });

  it('corpo ausente ou chave extra → 400', () => {
    expect(() => new ZodPipe(schema).transform(undefined)).toThrow(AppError);
    expect(() => new ZodPipe(schema).transform({ email: 'a@b.co', password: '12345678', x: 1 })).toThrow(AppError);
  });
});
