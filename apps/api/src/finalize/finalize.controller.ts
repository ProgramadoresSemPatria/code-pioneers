import { Body, Controller, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { finalizeSchema, type FinalizeInput, type FinalizeResult } from '@cp/shared/dto/result';
import { CurrentUser, type AuthUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { ZodPipe } from '../common/zod.pipe';
import { FinalizeService } from './finalize.service';

@Controller('enrollments')
@UseGuards(ThrottlerGuard, JwtGuard)
@Throttle({ default: { limit: 60, ttl: THROTTLE_TTL_MS } })
export class FinalizeController {
  constructor(@Inject(FinalizeService) private readonly finalizeService: FinalizeService) {}

  @Post(':id/finalize')
  @HttpCode(200)
  finalize(
    @Param('id') id: string,
    @Body(new ZodPipe(finalizeSchema)) body: FinalizeInput,
    @CurrentUser() user: AuthUser,
  ): Promise<FinalizeResult> {
    return this.finalizeService.finalize(user.id, id, body.shareEvidence);
  }
}
