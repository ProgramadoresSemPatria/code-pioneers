import { Module } from '@nestjs/common';
import { AssessmentsController } from './assessments.controller';
import { ExamService } from './exam.service';
import { GithubClient } from './github.client';
import { InterviewService } from './interview.service';
import { PracticalService } from './practical.service';

@Module({
  controllers: [AssessmentsController],
  providers: [
    ExamService,
    PracticalService,
    InterviewService,
    { provide: GithubClient, useFactory: () => new GithubClient() },
  ],
  exports: [ExamService],
})
export class AssessmentsModule {}
