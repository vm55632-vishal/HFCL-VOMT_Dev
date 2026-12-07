import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  BRAND_ASSET_LABELS,
  BRAND_ASSET_MAX_BYTES,
  DEFAULT_BRANDING,
  brandingSettingsSchema,
  detectFileType,
  type BrandAsset,
  type Branding,
  type BrandingSettings,
} from '@vop/shared';
import type { AppConfig } from '@vop/config';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth-user';
import { APP_CONFIG } from '../config/config.module';
import { PrismaService } from '../prisma/prisma.service';
import { SCAN_PROVIDER, type ScanProvider } from '../providers/contracts';

const ROW_ID = 'default';
/** How long the brand is kept in memory before it is read again (it rarely changes). */
const CACHE_MS = 30_000;

/** Image types a brand image may be (checked by content, not by name). SVG is not accepted. */
const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg' } as const;

const COLUMNS: Record<BrandAsset, { data: string; type: string }> = {
  logo: { data: 'logo', type: 'logoType' },
  favicon: { data: 'favicon', type: 'faviconType' },
  loginImage: { data: 'loginImage', type: 'loginImageType' },
  bannerImage: { data: 'bannerImage', type: 'bannerImageType' },
};

const esc = (v: string) => v.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/**
 * The installation's white-label brand (one row). Anyone may read it (the sign-in page needs it);
 * only the product admin (branding:manage, checked by the controller) changes it, and every change
 * is audited. Images are validated by content and malware-scanned before they are kept.
 */
@Injectable()
export class BrandingService {
  private cache: { at: number; value: Branding } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(SCAN_PROVIDER) private readonly scan: ScanProvider,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** The stored settings over the defaults, so a field added later still has a value. */
  private merge(stored: unknown): BrandingSettings {
    const merged = { ...DEFAULT_BRANDING, ...((stored as object | null) ?? {}) };
    const parsed = brandingSettingsSchema.safeParse(merged);
    return parsed.success ? parsed.data : DEFAULT_BRANDING;
  }

  async get(): Promise<Branding> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.value;
    const row = await this.prisma.platformBranding.findUnique({
      where: { id: ROW_ID },
      select: {
        settings: true,
        logoType: true,
        faviconType: true,
        loginImageType: true,
        bannerImageType: true,
        updatedAt: true,
      },
    });
    const version = row ? String(row.updatedAt.getTime()) : 'default';
    const asset = (kind: BrandAsset, present: unknown) =>
      present ? `branding/asset/${kind}?v=${version}` : null;
    const value: Branding = {
      ...this.merge(row?.settings),
      version,
      assets: {
        logo: asset('logo', row?.logoType),
        favicon: asset('favicon', row?.faviconType),
        loginImage: asset('loginImage', row?.loginImageType),
        bannerImage: asset('bannerImage', row?.bannerImageType),
      },
    };
    this.cache = { at: Date.now(), value };
    return value;
  }

  /** An uploaded image, or null when there is none. */
  async asset(kind: BrandAsset): Promise<{ data: Buffer; type: string } | null> {
    const col = COLUMNS[kind];
    const row = (await this.prisma.platformBranding.findUnique({
      where: { id: ROW_ID },
      select: { [col.data]: true, [col.type]: true } as Prisma.PlatformBrandingSelect,
    })) as Record<string, unknown> | null;
    const data = row?.[col.data] as Uint8Array | null | undefined;
    const type = row?.[col.type] as string | null | undefined;
    return data && type ? { data: Buffer.from(data), type } : null;
  }

  /** Saves the settings (already validated against the schema). */
  async update(actor: AuthUser, input: BrandingSettings): Promise<Branding> {
    const before = (await this.get()) as BrandingSettings;
    await this.prisma.platformBranding.upsert({
      where: { id: ROW_ID },
      create: {
        id: ROW_ID,
        settings: input as Prisma.InputJsonValue,
        updatedById: actor.id,
      },
      update: { settings: input as Prisma.InputJsonValue, updatedById: actor.id },
    });
    const changed = (Object.keys(input) as (keyof BrandingSettings)[]).filter(
      (k) => (before[k] ?? null) !== (input[k] ?? null),
    );
    await this.audit.append({
      action: 'branding.update',
      entityType: 'PlatformBranding',
      entityId: ROW_ID,
      actorId: actor.id,
      detail: { changed },
    });
    this.cache = null;
    return this.get();
  }

  /** Back to the Hero FinCorp defaults (settings only; uploaded images stay until removed). */
  async reset(actor: AuthUser): Promise<Branding> {
    await this.prisma.platformBranding.upsert({
      where: { id: ROW_ID },
      create: { id: ROW_ID, settings: {}, updatedById: actor.id },
      update: { settings: {}, updatedById: actor.id },
    });
    await this.audit.append({
      action: 'branding.reset',
      entityType: 'PlatformBranding',
      entityId: ROW_ID,
      actorId: actor.id,
      detail: {},
    });
    this.cache = null;
    return this.get();
  }

  /** Stores an uploaded image: PNG or JPG by content, within its size limit, scanned clean. */
  async upload(actor: AuthUser, kind: BrandAsset, file: Buffer): Promise<Branding> {
    const label = BRAND_ASSET_LABELS[kind];
    if (!file.length) throw new BadRequestException('The file is empty.');
    if (file.length > BRAND_ASSET_MAX_BYTES[kind]) {
      throw new BadRequestException(
        `${label} must be at most ${Math.round(BRAND_ASSET_MAX_BYTES[kind] / 1024)} KB.`,
      );
    }
    const type = detectFileType(file);
    if (type !== 'png' && type !== 'jpg') {
      throw new BadRequestException(`${label} must be a PNG or JPG image.`);
    }
    const scan = await this.scan.scan(file);
    if (!scan.clean) {
      await this.audit.append({
        action: 'branding.asset_rejected_malware',
        entityType: 'PlatformBranding',
        entityId: ROW_ID,
        actorId: actor.id,
        detail: { kind, signature: scan.signature },
      });
      throw new BadRequestException(
        `File rejected by malware scan (${scan.signature ?? 'infected'}).`,
      );
    }
    const col = COLUMNS[kind];
    const data = { [col.data]: file, [col.type]: IMAGE_MIME[type], updatedById: actor.id };
    await this.prisma.platformBranding.upsert({
      where: { id: ROW_ID },
      create: { id: ROW_ID, settings: {}, ...data } as Prisma.PlatformBrandingCreateInput,
      update: data as Prisma.PlatformBrandingUpdateInput,
    });
    await this.audit.append({
      action: 'branding.asset_upload',
      entityType: 'PlatformBranding',
      entityId: ROW_ID,
      actorId: actor.id,
      detail: { kind, bytes: file.length, type },
    });
    this.cache = null;
    return this.get();
  }

  async removeAsset(actor: AuthUser, kind: BrandAsset): Promise<Branding> {
    const col = COLUMNS[kind];
    await this.prisma.platformBranding.updateMany({
      where: { id: ROW_ID },
      data: { [col.data]: null, [col.type]: null, updatedById: actor.id },
    });
    await this.audit.append({
      action: 'branding.asset_remove',
      entityType: 'PlatformBranding',
      entityId: ROW_ID,
      actorId: actor.id,
      detail: { kind },
    });
    this.cache = null;
    return this.get();
  }

  // ---------- email identity ----------

  /** Where users open the platform: the client's domain when set, else the configured web URL. */
  private async webBase(): Promise<string> {
    const b = await this.get();
    return b.customDomain
      ? `https://${b.customDomain}`
      : this.config.api.publicUrl.replace(/\/+$/, '');
  }

  /** The From line: "Sender name <address>", using the platform address unless the brand sets one. */
  async sender(): Promise<string> {
    const b = await this.get();
    const address = b.emailFromAddress || this.config.email.from;
    const bare = /<([^>]+)>/.exec(address)?.[1] ?? address;
    return `"${b.emailSenderName.replace(/"/g, '')}" <${bare}>`;
  }

  /** A notification email in the brand's colours, with its logo and an "Open" button. */
  async emailHtml(input: {
    heading: string;
    message: string;
    link?: string | null;
  }): Promise<string> {
    const b = await this.get();
    const base = await this.webBase();
    // The uploaded logo, else the default brand's built-in one (served by the web app).
    const logoUrl = b.assets.logo
      ? `${base}/api/v1/${b.assets.logo}`
      : b.companyName === DEFAULT_BRANDING.companyName
        ? `${base}/assets/hero-fincorp-logo.png`
        : null;
    const logo = logoUrl
      ? `<img src="${esc(logoUrl)}" alt="${esc(b.companyName)}" height="36" style="display:block;height:36px;max-width:200px" />`
      : `<span style="font-size:18px;font-weight:700;color:#ffffff">${esc(b.companyName)}</span>`;
    const button = input.link
      ? `<p style="margin:24px 0 0"><a href="${esc(base + input.link)}" style="display:inline-block;padding:11px 22px;border-radius:8px;background:${b.primaryColor};color:#ffffff;font-weight:600;text-decoration:none">Open in ${esc(b.appName)}</a></p>`
      : '';
    return `<!doctype html><html><body style="margin:0;background:#f4f7f5;font-family:Segoe UI,Arial,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f7f5;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb">
<tr><td style="background:${b.sidebarColor};padding:18px 24px">${logo}</td></tr>
<tr><td style="height:4px;background:${b.secondaryColor};line-height:4px;font-size:0">&nbsp;</td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 12px;font-size:18px;color:#111827">${esc(input.heading)}</h1>
<p style="margin:0;font-size:15px;line-height:1.55">${esc(input.message)}</p>${button}
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">${esc(b.emailFooter)}<br />${esc(b.companyName)} · ${esc(b.appName)}</td></tr>
</table></td></tr></table></body></html>`;
  }
}
