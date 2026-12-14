import { basename, dirname } from 'node:path';
import { Controller, Get, Inject, Param, Res, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import type { ChallengeDto, TrailSummary } from '@cp/shared/dto/enrollment';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { TrailsService } from './trails.service';

/** Rotas públicas: 60 req/min por IP. */
@Controller('trails')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: THROTTLE_TTL_MS } })
export class TrailsController {
  constructor(@Inject(TrailsService) private readonly trails: TrailsService) {}

  @Get()
  list(): Promise<TrailSummary[]> {
    return this.trails.list();
  }

  @Get(':slug/challenge')
  challenge(@Param('slug') slug: string): ChallengeDto {
    return this.trails.challenge(slug);
  }

  @Get(':slug/challenge/amostras/:name')
  sample(@Param('slug') slug: string, @Param('name') name: string, @Res() res: Response): void {
    const file = this.trails.samplePath(slug, name);
    // attachment() define o Content-Type pela extensão; sobrescrevo para o navegador nunca interpretar o arquivo.
    res.attachment(name);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(basename(file), { root: dirname(file), dotfiles: 'deny', maxAge: 3_600_000 }, (err) => {
      if (!err || res.headersSent) return;
      res.removeHeader('Content-Disposition');
      res.removeHeader('Content-Type');
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Recurso não encontrado.' } });
    });
  }
}
