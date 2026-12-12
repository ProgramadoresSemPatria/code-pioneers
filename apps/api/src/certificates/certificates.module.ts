import { Inject, Module, Optional, type OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '../prisma/prisma';
import { CertificatesController } from './certificates.controller';
import { ensureSigningKey } from './signing-key';

@Module({ controllers: [CertificatesController] })
export class CertificatesModule implements OnModuleInit {
  constructor(@Optional() @Inject(PrismaClient) private readonly prisma?: PrismaClient) {}

  async onModuleInit(): Promise<void> {
    const privateKeyPem = process.env.CERT_SIGNING_PRIVATE_KEY;
    const keyId = process.env.CERT_SIGNING_KEY_ID;
    if (!this.prisma || !privateKeyPem || !keyId) return;
    await ensureSigningKey(this.prisma, privateKeyPem, keyId);
  }
}
