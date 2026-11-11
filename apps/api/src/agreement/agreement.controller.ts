import { Controller, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@vop/shared';
import { CurrentUser, type AuthUser } from '../auth/auth-user';
import { RequirePermissions } from '../authz/permissions.decorator';
import { AgreementService } from './agreement.service';

/** The vendor agreement after Legal approves it: manual upload or e-sign progress. */
@ApiTags('agreement')
@Controller('cases/:id/agreement')
export class AgreementController {
  constructor(private readonly agreements: AgreementService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.VendorRead)
  @ApiOperation({ summary: 'Agreement execution: status, e-sign signers, signed copies' })
  view(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.agreements.view(actor, id);
  }

  @Post('remind')
  @RequirePermissions(PERMISSIONS.VendorRead)
  @ApiOperation({ summary: 'E-sign: email the signing link again to whoever has not signed' })
  remind(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.agreements.remind(actor, id);
  }

  @Post('retrigger')
  @RequirePermissions(PERMISSIONS.VendorRead)
  @ApiOperation({ summary: 'E-sign: send a new request after the link expired or was declined' })
  retrigger(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.agreements.retrigger(actor, id);
  }

  @Post('submit')
  @RequirePermissions(PERMISSIONS.VendorEdit)
  @ApiOperation({ summary: 'Manual signature: submit the uploaded signed agreement' })
  submit(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.agreements.submitSigned(actor, id);
  }
}
