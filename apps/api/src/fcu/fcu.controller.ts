import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { memoryStorage } from 'multer';
import { z } from 'zod';
import { INDIAN_STATES, PERMISSIONS } from '@vop/shared';
import { CurrentUser, type AuthUser } from '../auth/auth-user';
import { RequirePermissions } from '../authz/permissions.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { FcuService } from './fcu.service';

const state = z.enum(INDIAN_STATES);
const ulid = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Invalid id.');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date (YYYY-MM-DD).');
const agencySchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    contactEmail: z.string().trim().email().max(254).nullable().optional(),
    state: state.nullable().optional(),
  })
  .strict();
const agencyUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(200).optional(),
    contactEmail: z.string().trim().email().max(254).nullable().optional(),
    state: state.nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'No changes provided.' });
const agencyUserSchema = z.object({ email: z.string().trim().email().max(254) }).strict();
const handoffSchema = z
  .object({ vendorState: state, agencyId: ulid, initiatedOn: day, handoffOn: day })
  .strict();
const answersSchema = z
  .object({ residentialAddressCheck: z.boolean(), officeAddressCheck: z.boolean() })
  .strict();

// Hard cap for the multipart parser; the configurable business limit is enforced in the service.
const HARD_LIMIT_BYTES = 25 * 1024 * 1024;

/** FCU vendor agencies (admin), handing a case to one (FCU), and the agency's own work. */
@ApiTags('fcu')
@Controller()
export class FcuController {
  constructor(private readonly fcu: FcuService) {}

  @Get('fcu/agencies')
  @RequirePermissions(PERMISSIONS.SettingsRead)
  @ApiOperation({ summary: 'FCU vendor agencies in this company, with their users (admin)' })
  agencies() {
    return this.fcu.listAgencies();
  }

  @Get('fcu/agencies/active')
  @RequirePermissions(PERMISSIONS.WorkflowStageApprove)
  @ApiOperation({ summary: 'Active FCU vendor agencies to hand a case to (FCU)' })
  activeAgencies() {
    return this.fcu.listAgencies(true);
  }

  @Post('fcu/agencies')
  @RequirePermissions(PERMISSIONS.SettingsManage)
  @ApiOperation({ summary: 'Add an FCU vendor agency (admin)' })
  createAgency(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(agencySchema)) body: z.infer<typeof agencySchema>,
  ) {
    return this.fcu.createAgency(actor, body);
  }

  @Patch('fcu/agencies/:id')
  @RequirePermissions(PERMISSIONS.SettingsManage)
  @ApiOperation({ summary: 'Rename an agency, change its email, or switch it off (admin)' })
  updateAgency(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(agencyUpdateSchema)) body: z.infer<typeof agencyUpdateSchema>,
  ) {
    return this.fcu.updateAgency(actor, id, body);
  }

  @Post('fcu/agencies/:id/users')
  @RequirePermissions(PERMISSIONS.UserManage)
  @ApiOperation({ summary: 'Link a user to an agency and give them the FCU vendor role (admin)' })
  addUser(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(agencyUserSchema)) body: z.infer<typeof agencyUserSchema>,
  ) {
    return this.fcu.addAgencyUser(actor, id, body.email);
  }

  @Delete('fcu/agencies/:id/users/:userId')
  @RequirePermissions(PERMISSIONS.UserManage)
  @ApiOperation({ summary: 'Unlink a user from an agency and remove the FCU vendor role (admin)' })
  removeUser(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Param('userId') userId: string,
  ) {
    return this.fcu.removeAgencyUser(actor, id, userId);
  }

  @Get('cases/:id/fcu')
  @RequirePermissions(PERMISSIONS.WorkflowStageApprove)
  @ApiOperation({ summary: 'FCU review set-up: process owner, dates, who conducts the checks' })
  review(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.fcu.reviewState(actor, id);
  }

  @Post('cases/:id/fcu/handoff')
  @RequirePermissions(PERMISSIONS.WorkflowStageApprove)
  @ApiOperation({ summary: 'Hand the address checks to an FCU vendor agency (FCU)' })
  handOff(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(handoffSchema)) body: z.infer<typeof handoffSchema>,
  ) {
    return this.fcu.handOff(actor, id, body);
  }

  // ---------- The agency's own work ----------

  @Get('fcu-agency/cases')
  @RequirePermissions(PERMISSIONS.FcuAgencyWork)
  @ApiOperation({ summary: 'Cases handed to my FCU agency' })
  agencyCases(@CurrentUser() actor: AuthUser) {
    return this.fcu.agencyCases(actor);
  }

  @Get('fcu-agency/cases/:id')
  @RequirePermissions(PERMISSIONS.FcuAgencyWork)
  @ApiOperation({ summary: 'A case handed to my agency: names, addresses and contacts only' })
  agencyCase(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.fcu.agencyCase(actor, id);
  }

  @Post('fcu-agency/cases/:id/documents')
  @RequirePermissions(PERMISSIONS.FcuAgencyWork)
  @UseInterceptors(
    FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: HARD_LIMIT_BYTES } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload a proof for an address check (scanned like any upload)' })
  agencyUpload(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('docType') docType: string,
  ) {
    if (!file) throw new BadRequestException('No file provided.');
    return this.fcu.agencyUpload(actor, id, docType, {
      buffer: file.buffer,
      originalname: file.originalname,
      mimetype: file.mimetype,
    });
  }

  @Delete('fcu-agency/cases/:id/documents/:docId')
  @RequirePermissions(PERMISSIONS.FcuAgencyWork)
  @ApiOperation({ summary: 'Remove a proof I uploaded, before handing the case back' })
  agencyRemove(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Param('docId') docId: string,
  ) {
    return this.fcu.agencyRemove(actor, id, docId);
  }

  @Post('fcu-agency/cases/:id/submit')
  @RequirePermissions(PERMISSIONS.FcuAgencyWork)
  @ApiOperation({ summary: 'Answer the address checks and hand the case back to FCU' })
  agencySubmit(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(answersSchema)) body: z.infer<typeof answersSchema>,
  ) {
    return this.fcu.agencySubmit(actor, id, body);
  }
}
