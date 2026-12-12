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
  examSubmitSchema,
  type AssessmentView,
  type ExamStartResponse,
  type ExamSubmitResult,
} from '@cp/shared/dto/assessment';
import { CurrentUser, type AuthUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { AppError } from '../common/errors';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { ExamService } from './exam.service';

@Controller('assessments')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: THROTTLE_TTL_MS } })
export class AssessmentsController {
  constructor(@Inject(ExamService) private readonly exam: ExamService) {}

  @Post('exam/start')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  startExam(@CurrentUser() user: AuthUser): Promise<ExamStartResponse> {
    return this.exam.startExam(user.id);
  }

  @Post('practical')
  submitPractical(): never {
    throw new NotImplementedException();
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
  retry(): never {
    throw new NotImplementedException();
  }

  @Get(':id')
  @UseGuards(JwtGuard)
  view(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<AssessmentView> {
    return this.exam.getAssessmentView(user.id, id);
  }
}
