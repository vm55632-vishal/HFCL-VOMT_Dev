import { Module } from '@nestjs/common';
import { VerificationService } from './verification.service';
import { PanVerificationService } from './pan-verification.service';
import { IdfyPanClient } from './idfy-pan.client';
import { PanCheckService } from './pan-check.service';
import { VerificationCacheService } from './verification-cache.service';
import { VerificationController, ReviewQueueController } from './verification.controller';
import { PanVerificationController } from './pan-verification.controller';

// VerificationProvider, crypto and audit are provided globally.
@Module({
  providers: [
    VerificationService,
    PanVerificationService,
    IdfyPanClient,
    PanCheckService,
    VerificationCacheService,
  ],
  controllers: [VerificationController, ReviewQueueController, PanVerificationController],
  exports: [VerificationService, PanVerificationService, PanCheckService, VerificationCacheService],
})
export class VerificationModule {}
