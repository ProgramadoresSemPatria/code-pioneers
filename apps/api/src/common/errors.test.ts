import {
  BadRequestException,
  Logger,
  ForbiddenException,
  HttpException,
  NotFoundException,
  NotImplementedException,
  UnauthorizedException,
} from '@nestjs/common';
import { InvalidTransitionError } from '@cp/shared/transitions';
import { ThrottlerException } from '@nestjs/throttler';
import { describe, expect, it, vi } from 'vitest';
import { ApiExceptionFilter, AppError, toErrorBody } from './errors';

describe('toErrorBody', () => {
  it('AppError mantém status, code e mensagem', () => {
    expect(toErrorBody(new AppError(409, 'EMAIL_TAKEN', 'Já existe.'))).toEqual({
      status: 409,
      body: { error: { code: 'EMAIL_TAKEN', message: 'Já existe.' } },
    });
  });

  it('AppError com details manda details no corpo; sem details, não há a chave', () => {
    expect(toErrorBody(new AppError(422, 'X', 'm', { remainingAttempts: 4 })).body).toEqual({
      error: { code: 'X', message: 'm', details: { remainingAttempts: 4 } },
    });
    expect('details' in toErrorBody(new AppError(422, 'X', 'm')).body.error).toBe(false);
  });

  it.each([
    [new BadRequestException('x'), 400, 'VALIDATION_ERROR'],
    [new UnauthorizedException(), 401, 'UNAUTHORIZED'],
    [new ForbiddenException(), 403, 'FORBIDDEN'],
    [new NotFoundException('Cannot GET /x'), 404, 'NOT_FOUND'],
    [new HttpException('c', 409), 409, 'CONFLICT'],
    [new HttpException('u', 422), 422, 'UNPROCESSABLE'],
    [new ThrottlerException(), 429, 'TOO_MANY_REQUESTS'],
    [new NotImplementedException(), 501, 'NOT_IMPLEMENTED'],
    [new HttpException('t', 418), 418, 'BAD_REQUEST'],
  ])('%o → %i %s', (ex, status, code) => {
    const r = toErrorBody(ex);
    expect(r.status).toBe(status);
    expect(r.body.error.code).toBe(code);
  });

  it('não repassa a mensagem do Nest (pode vazar rota/detalhe)', () => {
    expect(JSON.stringify(toErrorBody(new NotFoundException('Cannot GET /interno')).body)).not.toContain('interno');
  });

  it('erro do body-parser (JSON inválido, status 400) → 400', () => {
    expect(toErrorBody(Object.assign(new SyntaxError('Unexpected token'), { status: 400 })).status).toBe(400);
  });

  it('InvalidTransitionError → 409 INVALID_TRANSITION', () => {
    const err = new InvalidTransitionError('enrollment', 'IN_PROGRESS', 'CERTIFIED');
    expect(toErrorBody(err)).toEqual({
      status: 409,
      body: {
        error: {
          code: 'INVALID_TRANSITION',
          message: 'Transição inválida (enrollment): IN_PROGRESS -> CERTIFIED',
        },
      },
    });
  });

  it('erro inesperado → 500 INTERNAL sem stack nem mensagem original', () => {
    const r = toErrorBody(new Error('connection to db 10.0.0.5 refused'));
    expect(r.status).toBe(500);
    expect(r.body.error.code).toBe('INTERNAL');
    expect(JSON.stringify(r.body)).not.toContain('10.0.0.5');
    expect(toErrorBody('string solta').status).toBe(500);
  });
});

describe('ApiExceptionFilter', () => {
  function run(ex: unknown) {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const host = { switchToHttp: () => ({ getResponse: () => ({ status }) }) };
    new ApiExceptionFilter().catch(ex, host as never);
    return { status, json };
  }

  it('responde no formato comum', () => {
    const { status, json } = run(new AppError(401, 'INVALID_CREDENTIALS', 'x'));
    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith({ error: { code: 'INVALID_CREDENTIALS', message: 'x' } });
  });

  it('500 não vaza o erro no corpo (só o log do servidor tem o detalhe)', () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { status, json } = run(new Error('segredo interno'));
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
    expect(status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(json.mock.calls)).not.toContain('segredo interno');
  });
});
