import { Body, Controller, HttpCode, Inject, NotImplementedException, Post, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { adminRecoveryCodeSchema, type AdminRecoveryCodeInput } from '@cp/shared/dto/auth';
import { type AuthUser, CurrentUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { Roles, RolesGuard } from '../common/auth/roles';
import { ZodPipe } from '../common/zod.pipe';
import { AdminService } from './admin.service';

@Controller('admin')
export class AdminController {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}

  /** Stub (T1B): responde 501 até a T18. */
  @Post('certificates/:code/revoke')
  revoke(): never {
    throw new NotImplementedException();
  }

  @Post('users/recovery-code')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard, JwtGuard, RolesGuard)
  @Roles('ADMIN')
  regenerateRecoveryCode(
    @CurrentUser() admin: AuthUser,
    @Body(new ZodPipe(adminRecoveryCodeSchema)) body: AdminRecoveryCodeInput,
  ): Promise<{ recoveryCode: string }> {
    return this.admin.regenerateRecoveryCode(admin.id, body.email);
  }
}
