import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { certKeysSchema, type CertKeys } from '@cp/shared/dto/verify';
import { THROTTLE_TTL_MS } from '../common/throttle.module';
import { PrismaClient } from '../prisma/prisma';

@Controller('.well-known')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: THROTTLE_TTL_MS } })
export class WellKnownController {
  constructor(@Inject(PrismaClient) private readonly prisma: PrismaClient) {}

  @Get('cert-keys.json')
  async certKeys(): Promise<CertKeys> {
    const rows = await this.prisma.signingKey.findMany({
      orderBy: [{ active: 'desc' }, { createdAt: 'desc' }, { keyId: 'asc' }],
      select: { keyId: true, publicKey: true, active: true, retiredAt: true },
    });

    return certKeysSchema.parse({
      keys: rows.map((row) => ({
        keyId: row.keyId,
        alg: 'Ed25519' as const,
        publicKey: row.publicKey,
        active: row.active,
        retiredAt: row.retiredAt ? row.retiredAt.toISOString() : null,
      })),
    });
  }
}
