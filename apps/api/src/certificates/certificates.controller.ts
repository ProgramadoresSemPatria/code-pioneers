import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import {
  releaseRedeemSchema,
  type ReleaseRedeemInput,
} from '@cp/shared/dto/verify';
import { type AuthUser, CurrentUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { ZodPipe } from '../common/zod.pipe';
import { CertificatePdfService } from './certificate-pdf.service';
import { ReleaseService, type ReleaseView } from './release.service';

/** Liberação, emissão (T17) e download público do PDF do certificado (T18). */
@Controller('')
export class CertificatesController {
  constructor(
    @Inject(ReleaseService) private readonly release: ReleaseService,
    @Inject(CertificatePdfService) private readonly pdfService: CertificatePdfService,
  ) {}

  @Post('certificates/release')
  @HttpCode(200)
  @UseGuards(JwtGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: THROTTLE_TTL_MS } })
  redeem(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(releaseRedeemSchema)) body: ReleaseRedeemInput,
  ): Promise<{ code: string }> {
    return this.release.redeem(user.id, body.token, body.code);
  }

  @Post('enrollments/:id/release')
  @UseGuards(JwtGuard, ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: THROTTLE_TTL_MS } })
  newRelease(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
  ): Promise<ReleaseView> {
    return this.release.regenerate(user.id, id);
  }

  @Get('certificates/:code/pdf')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 20, ttl: THROTTLE_TTL_MS } })
  async pdf(@Param('code') code: string, @Res() res: Response): Promise<void> {
    const { publicCode, bytes } = await this.pdfService.generate(code);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="certificado-${publicCode}.pdf"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(Buffer.from(bytes));
  }
}
