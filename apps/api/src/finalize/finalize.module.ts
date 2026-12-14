import { Module } from '@nestjs/common';
import { FinalizeController } from './finalize.controller';
import { FinalizeService } from './finalize.service';
import { ResultController } from './result.controller';
import { ResultService } from './result.service';

@Module({
  controllers: [FinalizeController, ResultController],
  providers: [FinalizeService, ResultService],
})
export class FinalizeModule {}
