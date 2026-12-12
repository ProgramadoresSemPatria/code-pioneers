import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotImplementedException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  releaseRedeemSchema,
  type ReleaseRedeemInput,
} from '@cp/shared/dto/verify';
import { type AuthUser, CurrentUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { ZodPipe } from '../common/zod.pipe';
import { ReleaseService, type ReleaseView } from './release.service';

/** Liberação e emissão do certificado (T17); PDF público entra na T18. */
@Controller('')
export class CertificatesController {
  constructor(@Inject(ReleaseService) private readonly release: ReleaseService) {}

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
  pdf(): never {
    throw new NotImplementedException();
  }
}
