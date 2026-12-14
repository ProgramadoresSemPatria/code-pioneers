import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { JwtGuard } from './jwt.guard';
import { RolesGuard } from './roles';
import { requireJwtSecret, SessionService } from './session.service';

/** Sessão por cookie: JwtService, `SessionService` e os guards ficam disponíveis a todos os módulos. */
@Global()
@Module({
  imports: [JwtModule.registerAsync({ useFactory: () => ({ secret: requireJwtSecret() }) })],
  providers: [SessionService, JwtGuard, RolesGuard],
  exports: [JwtModule, SessionService, JwtGuard, RolesGuard],
})
export class SessionModule {}
