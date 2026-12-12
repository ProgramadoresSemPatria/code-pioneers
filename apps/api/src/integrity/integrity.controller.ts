import { Body, Controller, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { integrityEventsSchema } from '@cp/shared/dto/integrity';
import { type AuthUser, CurrentUser } from '../common/auth/auth-user';
import { JwtGuard } from '../common/auth/jwt.guard';
import { AppError } from '../common/errors';
import { IntegrityService } from './integrity.service';

/** O navegador nunca define a severidade: se vier, é descartada antes da validação estrita. */
function stripSeverity(body: unknown): unknown {
  if (typeof body !== 'object' || body === null || !Array.isArray((body as { events?: unknown }).events)) return body;
  const events = (body as { events: unknown[] }).events.map((e) => {
    if (typeof e !== 'object' || e === null || Array.isArray(e)) return e;
    const rest = { ...(e as Record<string, unknown>) };
    delete rest.severity;
    return rest;
  });
  return { ...body, events };
}

@Controller('integrity-events')
@UseGuards(JwtGuard)
export class IntegrityController {
  constructor(@Inject(IntegrityService) private readonly integrity: IntegrityService) {}

  @Post()
  @HttpCode(202)
  async record(@Body() body: unknown, @CurrentUser() user: AuthUser): Promise<{ accepted: number }> {
    const parsed = integrityEventsSchema.safeParse(stripSeverity(body));
    if (!parsed.success) {
      const fields = [...new Set(parsed.error.issues.map((i) => i.path.map(String).join('.') || '(corpo)'))];
      throw new AppError(422, 'UNPROCESSABLE', `Dados inválidos: ${fields.join(', ')}.`);
    }
    return { accepted: await this.integrity.record(user.id, parsed.data.events) };
  }
}
