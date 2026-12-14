import { Inject, Module, Optional, type OnModuleInit } from '@nestjs/common';
import { IntegrityModule } from '../integrity/integrity.module';
import { PrismaClient } from '../prisma/prisma';
import { CertificatePdfService } from './certificate-pdf.service';
import { CertificatesController } from './certificates.controller';
import { ReleaseService } from './release.service';
import { ensureSigningKey } from './signing-key';

@Module({
  imports: [IntegrityModule],
  controllers: [CertificatesController],
  providers: [ReleaseService, CertificatePdfService],
  exports: [ReleaseService],
})
export class CertificatesModule implements OnModuleInit {
  constructor(@Optional() @Inject(PrismaClient) private readonly prisma?: PrismaClient) {}

  async onModuleInit(): Promise<void> {
    const privateKeyPem = process.env.CERT_SIGNING_PRIVATE_KEY;
    const keyId = process.env.CERT_SIGNING_KEY_ID;
    if (!this.prisma || !privateKeyPem || !keyId) return;
    await ensureSigningKey(this.prisma, privateKeyPem, keyId);
  }
}
