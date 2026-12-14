import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import {
  comprehensionSubmitSchema,
  lessonProgressSchema,
  lessonViewQuerySchema,
  type ComprehensionSubmitInput,
  type ComprehensionView,
  type LessonProgressInput,
  type LessonViewQuery,
  type LessonView,
} from '@cp/shared/dto/enrollment';
import { type AuthUser, CurrentUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { ZodPipe } from '../common/zod.pipe';
import { LessonsService } from './lessons.service';

/** Cada envio da explicação custa uma chamada de IA: contador próprio e mais baixo (por IP). */
export const COMPREHENSION_THROTTLE_LIMIT = 6;

@Controller('')
@UseGuards(ThrottlerGuard, JwtGuard)
@Throttle({ default: { limit: 60, ttl: THROTTLE_TTL_MS } })
export class LessonsController {
  constructor(@Inject(LessonsService) private readonly lessons: LessonsService) {}

  @Get('lessons/:id')
  lesson(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    // `.catch({})`: valor desconhecido em `include` é ignorado (200 sem vídeo), nunca 400.
    @Query(new ZodPipe(lessonViewQuerySchema.catch({}))) query: LessonViewQuery,
  ): Promise<LessonView> {
    return this.lessons.getLesson(user.id, id, query.include === 'video');
  }

  @Post('lessons/:id/progress')
  @HttpCode(200)
  progress(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(lessonProgressSchema)) body: LessonProgressInput,
  ): Promise<{ completed: boolean }> {
    return this.lessons.saveProgress(user.id, id, body);
  }

  @Post('lessons/:id/comprehension')
  @HttpCode(202)
  @Throttle({ default: { limit: COMPREHENSION_THROTTLE_LIMIT, ttl: THROTTLE_TTL_MS } })
  submitComprehension(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(comprehensionSubmitSchema)) body: ComprehensionSubmitInput,
  ): Promise<{ checkId: string }> {
    return this.lessons.submitComprehension(user.id, id, body);
  }

  @Get('comprehension/:checkId')
  comprehension(
    @Param('checkId') checkId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<ComprehensionView> {
    return this.lessons.getCheck(user.id, checkId);
  }
}
