import { Controller, Get, Post, NotImplementedException } from '@nestjs/common';

/** Stub (T1B): as rotas existem para o contrato, mas respondem 501 até a T17/T18. */
@Controller('')
export class CertificatesController {
  @Post('certificates/release')
  redeem(): never {
    throw new NotImplementedException();
  }

  @Post('enrollments/:id/release')
  newRelease(): never {
    throw new NotImplementedException();
  }

  @Get('certificates/:code/pdf')
  pdf(): never {
    throw new NotImplementedException();
  }
}
