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
import { z } from 'zod';
import {
  examSubmitSchema,
  type AssessmentView,
  type ExamStartResponse,
  type ExamSubmitResult,
} from '@cp/shared/dto/assessment';
import { CurrentUser, type AuthUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { AppError } from '../common/errors';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { ZodPipe } from '../common/zod.pipe';
import { ExamService } from './exam.service';
import { InterviewService } from './interview.service';
import { PracticalService } from './practical.service';

// Só o formato do corpo: a URL em si é conferida pelo service (inválida → 422 REPO_INVALID, não 400).
const practicalBodySchema = z.strictObject({ repoUrl: z.string().max(300) });

/** Prova, prático, retry e consulta são reais; a entrevista segue stub (501) até a T14. */
@Controller('assessments')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: THROTTLE_TTL_MS } })
export class AssessmentsController {
  constructor(
    @Inject(ExamService) private readonly exam: ExamService,
    @Inject(PracticalService) private readonly practical: PracticalService,
    @Inject(InterviewService) private readonly interview: InterviewService,
  ) {}

  @Post('exam/start')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  startExam(@CurrentUser() user: AuthUser): Promise<ExamStartResponse> {
    return this.exam.startExam(user.id);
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
  @HttpCode(202)
  @UseGuards(JwtGuard)
  startInterview(@CurrentUser() user: AuthUser): Promise<{ assessmentId: string }> {
    return this.interview.startInterview(user.id);
  }

  @Post('interview/:id/turn')
  interviewTurn(): never {
    throw new NotImplementedException();
  }

  @Post(':id/submit')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  submitExam(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthUser,
  ): Promise<ExamSubmitResult> {
    const parsed = examSubmitSchema.safeParse(body);
    if (!parsed.success) {
      const fields = [
        ...new Set(parsed.error.issues.map((i) => i.path.map(String).join('.') || '(corpo)')),
      ];
      throw new AppError(422, 'UNPROCESSABLE', `Dados inválidos: ${fields.join(', ')}.`);
    }
    return this.exam.submitExam(user.id, id, parsed.data);
  }

  @Post(':id/retry')
  @HttpCode(202)
  @UseGuards(JwtGuard)
  retry(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<{ assessmentId: string }> {
    return this.practical.retry(user.id, id);
  }

  @Get(':id')
  @UseGuards(JwtGuard)
  view(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<AssessmentView> {
    return this.exam.getAssessmentView(user.id, id);
  }
}
