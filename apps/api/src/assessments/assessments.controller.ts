import { Controller, Get, Post, NotImplementedException } from '@nestjs/common';

/** Stub (T1B): as rotas existem para o contrato, mas respondem 501 até a T12-T14. */
@Controller('assessments')
export class AssessmentsController {
  @Post('exam/start')
  startExam(): never {
    throw new NotImplementedException();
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
