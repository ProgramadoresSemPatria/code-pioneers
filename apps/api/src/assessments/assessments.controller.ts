import { Body, Controller, Get, HttpCode, Inject, Param, Post, UseGuards, NotImplementedException } from '@nestjs/common';
import { z } from 'zod';
import type { AssessmentView } from '@cp/shared/dto/assessment';
import { type AuthUser, CurrentUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { ZodPipe } from '../common/zod.pipe';
import { PracticalService } from './practical.service';

// Só o formato do corpo: a URL em si é conferida pelo service (inválida → 422 REPO_INVALID, não 400).
const practicalBodySchema = z.strictObject({ repoUrl: z.string().max(300) });

/** Prático, retry e consulta (T13) são reais; as demais rotas seguem stub (501) até a T12 e a T14. */
@Controller('assessments')
export class AssessmentsController {
  constructor(@Inject(PracticalService) private readonly practical: PracticalService) {}

  @Post('exam/start')
  startExam(): never {
    throw new NotImplementedException();
  }

  @Post('practical')
  @HttpCode(202)
  @UseGuards(JwtGuard)
  submitPractical(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(practicalBodySchema)) body: { repoUrl: string },
  ): Promise<{ assessmentId: string }> {
    return this.practical.submit(user.id, body.repoUrl);
  }

  @Post('interview/start')
  startInterview(): never {
    throw new NotImplementedException();
  }

  @Post('interview/:id/turn')
  interviewTurn(): never {
    throw new NotImplementedException();
  }

  @Post(':id/submit')
  submitExam(): never {
    throw new NotImplementedException();
  }

  @Post(':id/retry')
  @HttpCode(202)
  @UseGuards(JwtGuard)
  retry(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<{ assessmentId: string }> {
    return this.practical.retry(user.id, id);
  }

  @Get(':id')
  @UseGuards(JwtGuard)
  view(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<AssessmentView> {
    return this.practical.view(user.id, id);
  }
}
