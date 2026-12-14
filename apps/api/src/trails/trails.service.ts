import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { challengeDtoSchema, trailSummarySchema, type ChallengeDto, type TrailSummary } from '@cp/shared/dto/enrollment';
import { trailSlugSchema, type TrailSlug } from '@cp/shared/public-code';
import { AppError } from '../common/errors';
import { ContentService } from '../content/content.service';
import { PrismaClient } from '../prisma/prisma';

import { stripSection } from './strip-section';

const notFound = (): AppError => new AppError(404, 'NOT_FOUND', 'Recurso não encontrado.');

@Injectable()
export class TrailsService {
  constructor(
    @Inject(PrismaClient) private readonly prisma: PrismaClient,
    @Inject(ContentService) private readonly content: ContentService,
  ) {}

  async list(): Promise<TrailSummary[]> {
    const trails = await this.prisma.trail.findMany({
      orderBy: { name: 'asc' },
      select: { slug: true, name: true, description: true },
    });
    return z.array(trailSummarySchema).parse(
      trails.map((t) => ({ slug: t.slug, name: t.name, description: t.description })),
    );
  }

  private parseSlug(raw: string): TrailSlug {
    const parsed = trailSlugSchema.safeParse(raw);
    if (!parsed.success) throw notFound();
    return parsed.data;
  }

  challenge(rawSlug: string): ChallengeDto {
    const slug = this.parseSlug(rawSlug);
    let loaded: ReturnType<ContentService['loadChallenge']>;
    try {
      loaded = this.content.loadChallenge(slug);
    } catch {
      throw notFound(); // desafio.md inexistente (ou caminho recusado)
    }
    return challengeDtoSchema.parse({
      desafio: loaded.desafio,
      rubrica: stripSection(loaded.rubrica ?? '', 'Foco da entrevista'),
      amostras: loaded.amostras.map((name) => ({
        name,
        url: `/trails/${slug}/challenge/amostras/${encodeURIComponent(name)}`,
      })),
    });
  }

  /** Caminho da amostra. Só nomes que estão exatamente na lista de `listSamples` (bloqueia path traversal). */
  samplePath(rawSlug: string, name: string): string {
    const slug = this.parseSlug(rawSlug);
    try {
      return this.content.samplePath(slug, name);
    } catch {
      throw notFound();
    }
  }
}
