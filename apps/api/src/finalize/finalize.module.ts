import { Module } from '@nestjs/common';
import { FinalizeController } from './finalize.controller';
import { FinalizeService } from './finalize.service';

@Module({
  controllers: [FinalizeController],
  providers: [FinalizeService],
})
export class FinalizeModule {}
