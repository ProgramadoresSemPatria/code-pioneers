import { Module } from '@nestjs/common';
import { QueuesModule } from '../common/queues.module';
import { ContentModule } from '../content/content.module';
import { LessonsController } from './lessons.controller';
import { LessonsService } from './lessons.service';

@Module({
  imports: [ContentModule, QueuesModule],
  controllers: [LessonsController],
  providers: [LessonsService],
})
export class LessonsModule {}
