import { Controller, Post, NotImplementedException } from '@nestjs/common';

/** Stub (T1B): as rotas existem para o contrato, mas respondem 501 até a T15. */
@Controller('integrity-events')
export class IntegrityController {
  @Post()
  record(): never {
    throw new NotImplementedException();
  }
}
