import { Controller, Get, NotImplementedException } from '@nestjs/common';

/** Stub (T1B): as rotas existem para o contrato, mas respondem 501 até a T9. */
@Controller('trails')
export class TrailsController {
  @Get()
  list(): never {
    throw new NotImplementedException();
  }

  @Get(':slug/challenge')
  challenge(): never {
    throw new NotImplementedException();
  }
}
