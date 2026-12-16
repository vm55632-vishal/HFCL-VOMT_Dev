import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Post,
  Put,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { PAN_RE, PERMISSIONS } from '@vop/shared';
import { CurrentUser, type AuthUser } from '../auth/auth-user';
import { RequirePermissions } from '../authz/permissions.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AuditService } from '../audit/audit.service';
import { PanCheckService } from './pan-check.service';
import { PanVerificationService } from './pan-verification.service';

const panSchema = z.object({ pan: z.string().min(10).max(10) }).strict();
type PanBody = z.infer<typeof panSchema>;

// IDfy checks the PAN together with the holder's name and date, so all three are required.
export const panCheckSchema = z
  .object({
    pan: z.string().trim().toUpperCase().regex(PAN_RE, 'Enter a valid PAN (e.g. ABCDE1234F).'),
    name: z
      .string()
      .trim()
      .min(1, "Enter the PAN holder's name.")
      .max(200, 'The name is too long.'),
    dob: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date as YYYY-MM-DD.')
      .refine((v) => {
        const d = new Date(`${v}T00:00:00Z`);
        return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v) && d <= new Date();
      }, 'Enter a real date that is not in the future.'),
  })
  .strict();
type PanCheckBody = z.infer<typeof panCheckSchema>;

const gstSchema = z.object({ gstin: z.string().min(15).max(15) }).strict();
type GstBody = z.infer<typeof gstSchema>;

const bankSchema = z
  .object({
    accountNumber: z.string().min(5).max(20),
    ifsc: z.string().min(11).max(11),
    panName: z.string().max(200).optional(),
    legalName: z.string().max(200).optional(),
    tradeName: z.string().max(200).optional(),
  })
  .strict();
type BankBody = z.infer<typeof bankSchema>;

const tokenSchema = z
  .object({ token: z.string().min(20), expiresAt: z.string().datetime().optional() })
  .strict();
type TokenBody = z.infer<typeof tokenSchema>;

@ApiTags('verification')
@Controller('verification')
export class PanVerificationController {
  constructor(
    private readonly pan: PanVerificationService,
    private readonly checks: PanCheckService,
    private readonly audit: AuditService,
  ) {}

  @Post('pan')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Start a PAN verification (PAN + holder name + date) with IDfy; poll for the result',
  })
  verify(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(panCheckSchema)) body: PanCheckBody,
  ) {
    assertMayVerifyPan(actor);
    return this.checks.start(actor, body);
  }

  @Get('pan/:id')
  @ApiOperation({ summary: 'Status and result of an own PAN verification' })
  panResult(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    assertMayVerifyPan(actor);
    return this.checks.get(actor, id);
  }

  @Post('gst')
  @ApiOperation({ summary: 'Verify a GSTIN against the registry (EY Nexus CVR-API)' })
  async verifyGst(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(gstSchema)) body: GstBody,
  ) {
    const allowed =
      actor.permissions.has(PERMISSIONS.VendorCreate) ||
      actor.permissions.has(PERMISSIONS.VendorEdit) ||
      actor.permissions.has(PERMISSIONS.VendorReadAll);
    if (!allowed) {
      throw new ForbiddenException('Not authorized to verify a GSTIN.');
    }
    const result = await this.pan.verifyGstin(body.gstin, `user:${actor.id}`);
    await this.audit.append({
      action: 'gst.verify',
      entityType: 'GstVerification',
      entityId: result.gstin,
      actorId: actor.id,
      detail: {
        verified: result.verified,
        status: result.details?.gstStatus ?? null,
        cached: result.cached ?? false,
      },
    });
    return result;
  }

  @Post('msme')
  @ApiOperation({ summary: 'Fetch MSME / Udyam registration for a PAN (EY Nexus CVR-API)' })
  async verifyMsme(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(panSchema)) body: PanBody,
  ) {
    const allowed =
      actor.permissions.has(PERMISSIONS.VendorCreate) ||
      actor.permissions.has(PERMISSIONS.VendorEdit) ||
      actor.permissions.has(PERMISSIONS.VendorReadAll);
    if (!allowed) {
      throw new ForbiddenException('Not authorized to verify MSME details.');
    }
    const result = await this.pan.verifyMsme(body.pan, `user:${actor.id}`);
    await this.audit.append({
      action: 'msme.verify',
      entityType: 'MsmeVerification',
      entityId: result.pan,
      actorId: actor.id,
      detail: {
        verified: result.verified,
        enterpriseType: result.details?.enterpriseType ?? null,
        cached: result.cached ?? false,
      },
    });
    return result;
  }

  @Post('bank')
  @ApiOperation({ summary: 'Verify a bank account (penny-less) and match the holder name' })
  async verifyBank(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(bankSchema)) body: BankBody,
  ) {
    const allowed =
      actor.permissions.has(PERMISSIONS.VendorCreate) ||
      actor.permissions.has(PERMISSIONS.VendorEdit) ||
      actor.permissions.has(PERMISSIONS.VendorReadAll);
    if (!allowed) {
      throw new ForbiddenException('Not authorized to verify a bank account.');
    }
    const result = await this.pan.verifyBank(
      body.accountNumber,
      body.ifsc,
      { panName: body.panName, legalName: body.legalName, tradeName: body.tradeName },
      `user:${actor.id}`,
    );
    await this.audit.append({
      action: 'bank.verify',
      entityType: 'BankVerification',
      // Audit on the IFSC + last 4 digits only — never the full account number.
      entityId: `${body.ifsc}:****${body.accountNumber.slice(-4)}`,
      actorId: actor.id,
      detail: {
        verified: result.verified,
        active: result.active ?? null,
        nameMatched: result.nameMatch?.matched ?? null,
        nameMatchScore: result.nameMatch?.score ?? null,
        cached: result.cached ?? false,
      },
    });
    return result;
  }

  @Put('pan/token')
  @RequirePermissions(PERMISSIONS.SettingsManage)
  @ApiOperation({ summary: 'Store/refresh the EY Nexus PAN API token (admin)' })
  async setToken(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(tokenSchema)) body: TokenBody,
  ) {
    await this.pan.setToken(body.token, body.expiresAt ? new Date(body.expiresAt) : undefined);
    await this.audit.append({
      action: 'pan.token.set',
      entityType: 'IntegrationToken',
      entityId: 'ey-nexus-pan',
      actorId: actor.id,
      detail: { expiresAt: body.expiresAt ?? null },
    });
    return { ok: true };
  }
}

/** Anyone who creates, edits or oversees vendors may verify a PAN (not just vendor:create). */
function assertMayVerifyPan(actor: AuthUser): void {
  const allowed =
    actor.permissions.has(PERMISSIONS.VendorCreate) ||
    actor.permissions.has(PERMISSIONS.VendorEdit) ||
    actor.permissions.has(PERMISSIONS.VendorReadAll);
  if (!allowed) throw new ForbiddenException('Not authorized to verify a PAN.');
}
