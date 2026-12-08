import { Controller, Post, NotImplementedException } from '@nestjs/common';

/** Stub (T1B): as rotas existem para o contrato, mas respondem 501 até a T16. */
@Controller('enrollments')
export class FinalizeController {
  @Post(':id/finalize')
  finalize(): never {
    throw new NotImplementedException();
  }
}
