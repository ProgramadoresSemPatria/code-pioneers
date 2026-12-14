import { Module } from '@nestjs/common';
import { VerifyController } from './verify.controller';
import { VerifyService } from './verify.service';
import { WellKnownController } from './well-known.controller';

@Module({
  controllers: [VerifyController, WellKnownController],
  providers: [VerifyService],
})
export class VerifyModule {}
