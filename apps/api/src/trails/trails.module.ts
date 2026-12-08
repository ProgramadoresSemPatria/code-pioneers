import { Module } from '@nestjs/common';
import { TrailsController } from './trails.controller';

@Module({ controllers: [TrailsController] })
export class TrailsModule {}
