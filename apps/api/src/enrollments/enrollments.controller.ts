import { Body, Controller, Get, Inject, Post, UseGuards } from '@nestjs/common';
import {
  createEnrollmentSchema,
  type CreateEnrollmentInput,
  type EnrollmentCreated,
  type EnrollmentOverview,
} from '@cp/shared/dto/enrollment';
import { type AuthUser, CurrentUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { ZodPipe } from '../common/zod.pipe';
import { EnrollmentsService } from './enrollments.service';

@Controller('enrollments')
@UseGuards(JwtGuard)
export class EnrollmentsController {
  constructor(@Inject(EnrollmentsService) private readonly enrollments: EnrollmentsService) {}

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(createEnrollmentSchema)) body: CreateEnrollmentInput,
  ): Promise<EnrollmentCreated> {
    return this.enrollments.create(user.id, body.trailSlug);
  }

  @Get('me')
  overview(@CurrentUser() user: AuthUser): Promise<EnrollmentOverview> {
    return this.enrollments.overview(user.id);
  }
}
