import { Controller, Get, Post, NotImplementedException } from '@nestjs/common';

/** Stub (T1B): as rotas existem para o contrato, mas respondem 501 até a T8. */
@Controller('auth')
export class AuthController {
  @Post('register')
  register(): never {
    throw new NotImplementedException();
  }

  @Post('login')
  login(): never {
    throw new NotImplementedException();
  }

  @Post('logout')
  logout(): never {
    throw new NotImplementedException();
  }

  @Get('me')
  me(): never {
    throw new NotImplementedException();
  }
}
