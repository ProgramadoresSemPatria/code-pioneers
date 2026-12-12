import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { PrismaModule } from '../prisma/prisma.module';
import { resolveAiMode } from './ai/ai-mode';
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
          model: process.env.AI_MODEL ?? 'mock',
        }),
    },
  ],
  exports: [AiService],
})
export class JobsModule {}
