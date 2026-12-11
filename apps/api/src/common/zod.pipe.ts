import { type PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';
import { AppError } from './errors';

/** Valida o valor com um schema Zod. Erro → 400 VALIDATION_ERROR citando os campos, nunca os valores. */
export class ZodPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    const fields = [
      ...new Set(result.error.issues.map((i) => (i.path.length > 0 ? i.path.map(String).join('.') : '(corpo)'))),
    ];
    throw new AppError(400, 'VALIDATION_ERROR', `Dados inválidos: ${fields.join(', ')}.`);
  }
}
