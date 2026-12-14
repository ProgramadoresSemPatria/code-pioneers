import { Controller, HttpCode, Logger, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { AppError } from '../common/errors';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { CSP_REPORT_TYPES, summarizeCspReports } from './csp-report';

/** Recebe relatórios de violação da CSP do web e só registra um resumo no log (ADR 0030). */
@Controller('csp-report')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 30, ttl: THROTTLE_TTL_MS } })
export class CspReportController {
  private readonly logger = new Logger('CspReport');

  @Post()
  @HttpCode(204)
  report(@Req() req: Request): void {
    if (!req.is(CSP_REPORT_TYPES)) {
      throw new AppError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Envie o relatório como application/csp-report ou application/reports+json.',
      );
    }
    for (const v of summarizeCspReports(req.body)) {
      this.logger.warn(`csp-violation ${JSON.stringify(v)}`);
    }
  }
}
