import { Controller, Get, Post, NotImplementedException } from '@nestjs/common';

/** Stub (T1B): as rotas existem para o contrato, mas respondem 501 até a T11. */
@Controller('')
export class LessonsController {
  @Post('lessons/:id/progress')
  progress(): never {
    throw new NotImplementedException();
  }

  @Post('lessons/:id/comprehension')
  submitComprehension(): never {
    throw new NotImplementedException();
  }

  @Get('comprehension/:checkId')
  comprehension(): never {
    throw new NotImplementedException();
  }
}
