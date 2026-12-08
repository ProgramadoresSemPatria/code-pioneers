import { Controller, Post, NotImplementedException } from '@nestjs/common';

/** Stub (T1B): as rotas existem para o contrato, mas respondem 501 até a T18. */
@Controller('admin')
export class AdminController {
  @Post('certificates/:code/revoke')
  revoke(): never {
    throw new NotImplementedException();
  }
}
