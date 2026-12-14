import { Global, Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import { createPrismaClient, PrismaClient } from './prisma';

@Global()
@Module({
  providers: [{ provide: PrismaClient, useFactory: () => createPrismaClient() }],
  exports: [PrismaClient],
})
export class PrismaModule implements OnModuleDestroy {
  constructor(@Inject(PrismaClient) private readonly client: PrismaClient) {}

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }
}
