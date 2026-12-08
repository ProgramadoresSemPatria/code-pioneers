import { Controller, Get, Post, NotImplementedException } from '@nestjs/common';

/** Stub (T1B): as rotas existem para o contrato, mas respondem 501 até a T9. */
@Controller('enrollments')
export class EnrollmentsController {
  @Post()
  create(): never {
    throw new NotImplementedException();
  }

  @Get('me')
  overview(): never {
    throw new NotImplementedException();
  }
}
