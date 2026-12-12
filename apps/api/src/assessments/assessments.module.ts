import { Module } from '@nestjs/common';
import { AssessmentsController } from './assessments.controller';
import { ExamService } from './exam.service';

@Module({
  controllers: [AssessmentsController],
  providers: [ExamService],
  exports: [ExamService],
})
export class AssessmentsModule {}
