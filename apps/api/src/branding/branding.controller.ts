import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  BRAND_ASSETS,
  BRAND_ASSET_MAX_BYTES,
  PERMISSIONS,
  brandingSettingsSchema,
  type BrandAsset,
  type BrandingSettings,
} from '@vop/shared';
import { CurrentUser, type AuthUser } from '../auth/auth-user';
import { Public } from '../authz/public.decorator';
import { RequirePermissions } from '../authz/permissions.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { BrandingService } from './branding.service';

const MAX_UPLOAD = Math.max(...Object.values(BRAND_ASSET_MAX_BYTES));

function assetKind(kind: string): BrandAsset {
  if (!(BRAND_ASSETS as readonly string[]).includes(kind)) {
    throw new NotFoundException('Unknown brand image.');
  }
  return kind as BrandAsset;
}

/**
 * White-label branding. Reading is public (the sign-in page shows the brand before anyone signs
 * in); every change needs branding:manage (the product admin) and is audited.
 */
@ApiTags('branding')
@Controller('branding')
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'The brand: name, colours, sign-in page, fonts and image links (public)',
  })
  get() {
    return this.branding.get();
  }

  @Public()
  @Get('asset/:kind')
  @ApiOperation({ summary: 'A brand image: logo, favicon or sign-in background (public)' })
  async asset(@Param('kind') kind: string, @Res() res: Response) {
    const found = await this.branding.asset(assetKind(kind));
    if (!found) throw new NotFoundException('No image uploaded.');
    res.set({
      'Content-Type': found.type,
      'Content-Length': String(found.data.length),
      // Links carry the brand version (?v=), so a new upload is a new URL.
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
      // The website (and emails) may be on another origin than the API.
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    res.end(found.data);
  }

  @Put()
  @RequirePermissions(PERMISSIONS.BrandingManage)
  @ApiOperation({ summary: 'Save the brand settings (product admin)' })
  update(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(brandingSettingsSchema)) body: BrandingSettings,
  ) {
    return this.branding.update(actor, body);
  }

  @Post('reset')
  @RequirePermissions(PERMISSIONS.BrandingManage)
  @ApiOperation({ summary: 'Reset the brand settings to the defaults (product admin)' })
  reset(@CurrentUser() actor: AuthUser) {
    return this.branding.reset(actor);
  }

  @Post('asset/:kind')
  @RequirePermissions(PERMISSIONS.BrandingManage)
  @UseInterceptors(
    FileInterceptor('file', { storage: memoryStorage(), limits: { fileSize: MAX_UPLOAD } }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload a brand image: PNG or JPG, scanned (product admin)' })
  upload(
    @CurrentUser() actor: AuthUser,
    @Param('kind') kind: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file) throw new BadRequestException('No file provided.');
    return this.branding.upload(actor, assetKind(kind), file.buffer);
  }

  @Delete('asset/:kind')
  @RequirePermissions(PERMISSIONS.BrandingManage)
  @ApiOperation({ summary: 'Remove a brand image (product admin)' })
  remove(@CurrentUser() actor: AuthUser, @Param('kind') kind: string) {
    return this.branding.removeAsset(actor, assetKind(kind));
  }
}
