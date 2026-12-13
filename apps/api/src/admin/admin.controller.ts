import { Body, Controller, HttpCode, Inject, Param, Post, UseGuards } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { adminRecoveryCodeSchema, type AdminRecoveryCodeInput } from '@cp/shared/dto/auth';
import { revokeSchema, type RevokeInput } from '@cp/shared/dto/verify';
import { type AuthUser, CurrentUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { Roles, RolesGuard } from '../common/auth/roles';
import { ZodPipe } from '../common/zod.pipe';
import { AdminService } from './admin.service';

// Rejeita NUL (\u0000): o Postgres recusa bytes nulos em texto.
const revokeBodySchema = revokeSchema.refine((v) => !v.reason.includes('\u0000'), {
  path: ['reason'],
  message: 'caractere inválido',
});

@Controller('admin')
export class AdminController {
  constructor(@Inject(AdminService) private readonly admin: AdminService) {}

  @Post('certificates/:code/revoke')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard, JwtGuard, RolesGuard)
  @Roles('ADMIN')
  revoke(
    @CurrentUser() admin: AuthUser,
    @Param('code') code: string,
    @Body(new ZodPipe(revokeBodySchema)) body: RevokeInput,
  ): Promise<{ code: string; status: 'REVOKED' }> {
    return this.admin.revokeCertificate(admin.id, code, body.reason);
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
