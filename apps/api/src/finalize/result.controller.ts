import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { ResultView } from '@cp/shared/dto/result';
import { CurrentUser, type AuthUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { ResultService } from './result.service';

@Controller('enrollments')
@UseGuards(ThrottlerGuard, JwtGuard)
@Throttle({ default: { limit: 60, ttl: THROTTLE_TTL_MS } })
export class ResultController {
  constructor(@Inject(ResultService) private readonly results: ResultService) {}

  // `me/result` é rota fixa: nenhuma rota GET `:id` em /enrollments, então `me` não vira id.
  @Get('me/result')
  myResult(@CurrentUser() user: AuthUser): Promise<ResultView> {
    return this.results.getMyResult(user.id);
  }
}
