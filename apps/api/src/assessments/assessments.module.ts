import { Module } from '@nestjs/common';
import { AI_QUEUE, BullAiQueue } from '../jobs/ai-queue';
import { AssessmentsController } from './assessments.controller';
import { GithubClient } from './github.client';
import { PracticalService } from './practical.service';

@Module({
  controllers: [AssessmentsController],
  providers: [
    PracticalService,
    { provide: GithubClient, useFactory: () => new GithubClient() },
    { provide: AI_QUEUE, useClass: BullAiQueue },
  ],
})
export class AssessmentsModule {}
