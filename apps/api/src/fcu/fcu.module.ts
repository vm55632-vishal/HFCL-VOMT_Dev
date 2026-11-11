import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module';
import { LifecycleModule } from '../lifecycle/lifecycle.module';
import { FcuController } from './fcu.controller';
import { FcuService } from './fcu.service';

@Module({
  imports: [DocumentsModule, LifecycleModule],
  providers: [FcuService],
  controllers: [FcuController],
  exports: [FcuService],
})
export class FcuModule {}
