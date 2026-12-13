import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { PrismaModule } from '../prisma/prisma.module';
import { resolveAiMode, resolveAiModel, resolveAiProvider } from './ai/ai-mode';
import { AiService } from './ai/ai.service';

/** Módulo do processo de jobs. Os processors reais entram pelo mapa em `processors/index.ts`. */
@Module({
  imports: [ContentModule, PrismaModule],
  providers: [
    {
      provide: AiService,
      useFactory: () =>
        new AiService({
          mode: resolveAiMode(process.env),
          provider: resolveAiProvider(process.env),
          model: resolveAiModel(process.env),
        }),
    },
  ],
  exports: [AiService],
})
export class JobsModule {}
