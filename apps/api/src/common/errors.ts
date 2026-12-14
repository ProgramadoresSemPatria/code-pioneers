import { InvalidTransitionError } from '@cp/shared/transitions';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { redactSensitiveText } from './redact-log';

/** Detalhes estruturados e seguros para o cliente (ex.: tentativas restantes). */
export type ErrorDetails = Record<string, string | number | boolean>;

/**
 * Erro de negócio com status e código estável. A mensagem é a que o cliente vê.
 * `details` vai no corpo: só o servidor o preenche (contadores, limites), nunca eco de entrada
 * do usuário nem segredo.
 */
export class AppError extends HttpException {
  readonly code: string;
  readonly details?: ErrorDetails;

  constructor(status: number, code: string, message: string, details?: ErrorDetails) {
    super({ code, message }, status);
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

const CODE_BY_STATUS: Record<number, { code: string; message: string }> = {
  400: { code: 'VALIDATION_ERROR', message: 'Requisição inválida.' },
  401: { code: 'UNAUTHORIZED', message: 'Autenticação necessária.' },
  403: { code: 'FORBIDDEN', message: 'Acesso negado.' },
  404: { code: 'NOT_FOUND', message: 'Recurso não encontrado.' },
  409: { code: 'CONFLICT', message: 'Conflito com o estado atual do recurso.' },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'Corpo da requisição grande demais.' },
  422: { code: 'UNPROCESSABLE', message: 'Não foi possível processar a requisição.' },
  429: { code: 'TOO_MANY_REQUESTS', message: 'Muitas requisições. Tente novamente em instantes.' },
  501: { code: 'NOT_IMPLEMENTED', message: 'Ainda não implementado.' },
};

const INTERNAL = { code: 'INTERNAL', message: 'Erro interno. Tente novamente.' };

export type ErrorBody = { error: { code: string; message: string; details?: ErrorDetails } };

function statusOf(exception: unknown): number | null {
  if (exception instanceof HttpException) return exception.getStatus();
  // Erros do body-parser (JSON inválido, corpo grande) trazem `status` 4xx e não são HttpException.
  if (typeof exception === 'object' && exception !== null) {
    const status = (exception as { status?: unknown }).status;
    if (typeof status === 'number' && status >= 400 && status < 500) return status;
  }
  return null;
}

/** Converte qualquer exceção em `{ error: { code, message, details? } }`, sem stack nem detalhes internos. */
export function toErrorBody(exception: unknown): { status: number; body: ErrorBody } {
  if (exception instanceof AppError) {
    const response = exception.getResponse() as { message: string };
    const error: ErrorBody['error'] = { code: exception.code, message: response.message };
    if (exception.details !== undefined) error.details = { ...exception.details };
    return { status: exception.getStatus(), body: { error } };
  }
  if (exception instanceof InvalidTransitionError) {
    return { status: 409, body: { error: { code: 'INVALID_TRANSITION', message: exception.message } } };
  }
  const status = statusOf(exception);
  if (status !== null) {
    const known = CODE_BY_STATUS[status] ?? { code: 'BAD_REQUEST', message: 'Requisição inválida.' };
    return { status, body: { error: { ...known } } };
  }
  return { status: 500, body: { error: { ...INTERNAL } } };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const { status, body } = toErrorBody(exception);
    if (status >= 500 && status !== 501) {
      // Só o erro (nunca o corpo da requisição) vai para o log; o cliente não recebe nada disso.
      this.logger.error(
        redactSensitiveText(
          exception instanceof Error ? (exception.stack ?? exception.message) : 'Exceção não-Error lançada',
        ),
      );
    }
    host.switchToHttp().getResponse<Response>().status(status).json(body);
  }
}
