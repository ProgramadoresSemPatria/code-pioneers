import {
  Controller,
  Get,
  Inject,
  NotImplementedException,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import type { VerifyResponse } from '@cp/shared/dto/verify';
import { AppError } from '../common/errors';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import {
  verifyCodeParamSchema,
  verifyMethodQuerySchema,
  VerifyService,
} from './verify.service';

@Controller('')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: THROTTLE_TTL_MS } })
export class VerifyController {
  constructor(@Inject(VerifyService) private readonly verifyService: VerifyService) {}

  @Get('verify/:code')
  verify(
    @Param('code') rawCode: string,
    @Query('m') rawMethod: unknown,
    @Req() req: Request,
  ): Promise<VerifyResponse> {
    const parsedCode = verifyCodeParamSchema.safeParse(rawCode);
    if (!parsedCode.success) {
      throw new AppError(400, 'INVALID_CODE', 'Código de certificado inválido.');
    }
    const parsedMethod = verifyMethodQuerySchema.safeParse(rawMethod);
    if (!parsedMethod.success) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Parâmetro "m" inválido.');
    }
    return this.verifyService.verify(parsedCode.data, parsedMethod.data, {
      ip: req.ip ?? '',
      userAgent: req.get('user-agent') ?? '',
    });
  }

  /** Stub (T1B): entra na Etapa 2 da T18. */
  @Get('.well-known/cert-keys.json')
  certKeys(): never {
    throw new NotImplementedException();
  }
}
