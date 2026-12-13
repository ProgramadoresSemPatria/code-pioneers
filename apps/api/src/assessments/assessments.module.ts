import { Module } from '@nestjs/common';
import { AssessmentsController } from './assessments.controller';
import { ExamService } from './exam.service';
import { GithubClient } from './github.client';
import { PracticalService } from './practical.service';

@Module({
  controllers: [AssessmentsController],
  providers: [ExamService, PracticalService, { provide: GithubClient, useFactory: () => new GithubClient() }],
  exports: [ExamService],
})
export class AssessmentsModule {}
