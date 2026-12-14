import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { PrismaModule } from '../prisma/prisma.module';
import { resolveAiMode, resolveAiModel, resolveGeminiApiKey } from './ai/ai-mode';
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
          model: resolveAiModel(process.env),
          apiKey: resolveGeminiApiKey(process.env),
        }),
    },
  ],
  exports: [AiService],
})
export class JobsModule {}
