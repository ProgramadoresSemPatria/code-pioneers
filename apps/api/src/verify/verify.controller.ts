import { Controller, Get, NotImplementedException } from '@nestjs/common';

/** Stub (T1B): as rotas existem para o contrato, mas respondem 501 até a T18. */
@Controller('')
export class VerifyController {
  @Get('verify/:code')
  verify(): never {
    throw new NotImplementedException();
  }

  @Get('.well-known/cert-keys.json')
  certKeys(): never {
    throw new NotImplementedException();
  }
}
