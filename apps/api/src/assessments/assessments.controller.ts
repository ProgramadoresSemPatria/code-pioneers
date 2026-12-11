import {
  Controller,
  Get,
  HttpCode,
  Inject,
  NotImplementedException,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { ExamStartResponse } from '@cp/shared/dto/assessment';
import { CurrentUser, type AuthUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { ExamService } from './exam.service';

@Controller('assessments')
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
  submitExam(): never {
    throw new NotImplementedException();
  }

  @Post(':id/retry')
  retry(): never {
    throw new NotImplementedException();
  }

  @Get(':id')
  view(): never {
    throw new NotImplementedException();
  }
}
