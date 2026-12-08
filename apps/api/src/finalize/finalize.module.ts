import { Module } from '@nestjs/common';
import { FinalizeController } from './finalize.controller';

@Module({ controllers: [FinalizeController] })
export class FinalizeModule {}
