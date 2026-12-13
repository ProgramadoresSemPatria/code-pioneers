import { Module } from '@nestjs/common';
import { ContentModule } from '../content/content.module';
import { TrailsController } from './trails.controller';
import { TrailsService } from './trails.service';

@Module({ imports: [ContentModule], controllers: [TrailsController], providers: [TrailsService] })
export class TrailsModule {}
