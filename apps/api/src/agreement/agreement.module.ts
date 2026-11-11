import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module';
import { LifecycleModule } from '../lifecycle/lifecycle.module';
import { AgreementController } from './agreement.controller';
import { AgreementService } from './agreement.service';

@Module({
  imports: [DocumentsModule, LifecycleModule],
  providers: [AgreementService],
  controllers: [AgreementController],
  exports: [AgreementService],
})
export class AgreementModule {}
