import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  loginSchema,
  recoverSchema,
  regenerateRecoveryCodeSchema,
  registerSchema,
  type LoginInput,
  type RecoverInput,
  type RegenerateRecoveryCodeInput,
  type RegisterInput,
  type UserDto,
} from '@cp/shared/dto/auth';
import { type AuthUser, CurrentUser } from '../common/auth/auth-user';
import { clientIp } from '../common/client-ip';
import { JwtGuard } from '../common/auth/jwt.guard';
import { SessionService } from '../common/auth/session.service';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { ZodPipe } from '../common/zod.pipe';
import { AuthService, toUserDto } from './auth.service';

/** Limite de 10/min por IP nas rotas que testam credenciais; `me` e `logout` não contam (são leves e frequentes). */
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SessionService) private readonly session: SessionService,
  ) {}

  @Post('register')
  async register(
    @Body(new ZodPipe(registerSchema)) body: RegisterInput,
    @Res({ passthrough: true }) res: Response,
  ): Promise<UserDto & { recoveryCode: string }> {
    const { user, recoveryCode } = await this.auth.register(body);
    await this.session.issue(res, user);
    return { ...toUserDto(user), recoveryCode };
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<UserDto> {
    const user = await this.auth.login(body, clientIp(req));
    await this.session.issue(res, user);
    return toUserDto(user);
  }

  @Post('logout')
  @HttpCode(204)
  @SkipThrottle()
  logout(@Res({ passthrough: true }) res: Response): void {
    this.session.clear(res);
  }

  @Get('me')
  @SkipThrottle()
  @UseGuards(JwtGuard)
  me(@CurrentUser() user: AuthUser): UserDto {
    return toUserDto(user);
  }

  @Post('password/recover')
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: THROTTLE_TTL_MS } })
  recover(@Body(new ZodPipe(recoverSchema)) body: RecoverInput): Promise<{ recoveryCode: string }> {
    return this.auth.recover(body);
  }

  @Post('recovery-code')
  @HttpCode(200)
  @UseGuards(JwtGuard)
  regenerate(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(regenerateRecoveryCodeSchema)) body: RegenerateRecoveryCodeInput,
  ): Promise<{ recoveryCode: string }> {
    return this.auth.regenerateRecoveryCode(user.id, body.password);
  }
}
