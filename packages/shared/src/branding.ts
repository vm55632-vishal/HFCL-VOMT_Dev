import { z } from 'zod';

/**
 * White-label branding: everything a client can change about how the platform looks and introduces
 * itself (logo, name, colours, sign-in page, fonts, dashboard welcome, favicon, email identity and
 * domain). One brand per installation, managed by the product admin only (`branding:manage`).
 * The defaults are the Hero FinCorp theme.
 */

/** Fonts a brand may use. They are self-hosted with the web app (no calls to font servers). */
export const BRAND_FONTS = [
  'Inter',
  'Poppins',
  'Roboto',
  'Open Sans',
  'Nunito Sans',
  'Lato',
  'Montserrat',
  'System',
] as const;
export type BrandFont = (typeof BRAND_FONTS)[number];

/** Images a brand can upload. */
export const BRAND_ASSETS = ['logo', 'favicon', 'loginImage', 'bannerImage'] as const;
export type BrandAsset = (typeof BRAND_ASSETS)[number];

/** Largest upload accepted for each image, in bytes. */
export const BRAND_ASSET_MAX_BYTES: Record<BrandAsset, number> = {
  logo: 512 * 1024,
  favicon: 128 * 1024,
  loginImage: 2 * 1024 * 1024,
  bannerImage: 2 * 1024 * 1024,
};

export const BRAND_ASSET_LABELS: Record<BrandAsset, string> = {
  logo: 'Company logo',
  favicon: 'Favicon',
  loginImage: 'Sign-in background image',
  bannerImage: 'Dashboard banner image',
};

const hex = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #0F8A45.')
  .transform((v) => v.toUpperCase());
const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

/** The editable brand settings (everything except the uploaded images). */
export const brandingSettingsSchema = z
  .object({
    /** Product name shown in the browser tab, sidebar and emails, e.g. "Hero Vendor Hub". */
    appName: text(60).min(2),
    /** The client company, e.g. "Hero FinCorp". */
    companyName: text(80).min(2),
    /** Main brand colour: buttons, links, active items. */
    primaryColor: hex,
    /** Supporting colour: highlights, accents. */
    secondaryColor: hex,
    /** Sidebar background. */
    sidebarColor: hex,
    /** Background of the active sidebar item; also progress bars and chart highlights. */
    sidebarActiveColor: hex,
    /** Light tint for banners, table headers and soft highlights. */
    tintColor: hex,
    fontFamily: z.enum(BRAND_FONTS),
    /** Sign-in page. */
    loginTitle: text(80).min(2),
    loginSubtitle: text(200),
    loginBackgroundColor: hex,
    /** Dashboard greeting line under "Good morning, {name}". */
    welcomeMessage: text(200),
    /** Short line shown on the dashboard banner, e.g. "Building Stronger Partnerships". */
    bannerTagline: text(80),
    /** Email identity. */
    emailSenderName: text(80).min(2),
    emailFromAddress: z
      .string()
      .trim()
      .email('Use a valid email address.')
      .max(254)
      .nullable()
      .optional()
      .or(z.literal('').transform(() => null)),
    emailFooter: text(300),
    /** Where the platform is served for this client, e.g. vendors.clientdomain.com (no https://). */
    customDomain: optionalText(253).refine(
      (v) => !v || /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(v),
      'Use a domain like vendors.clientdomain.com (no https://).',
    ),
    /** Help & Support: a web page or an email address. */
    supportUrl: optionalText(300).refine(
      (v) => !v || /^https:\/\/\S+$/i.test(v) || /^\S+@\S+\.\S+$/.test(v),
      'Use an https:// link or an email address.',
    ),
  })
  .strict();
export type BrandingSettings = z.infer<typeof brandingSettingsSchema>;

/** The brand as the app reads it: settings plus where the uploaded images are (null = none). */
export interface Branding extends BrandingSettings {
  /** Changes whenever the brand changes (cache key for images). */
  version: string;
  assets: Record<BrandAsset, string | null>;
}

/**
 * The Hero FinCorp theme (their published brand palette: Deep Green #174035, Fresh Green #47EE40,
 * Pale Green #EDFFE8, Vibrant Orange #FA4616): used until the product admin changes anything, and
 * by "Reset".
 */
export const DEFAULT_BRANDING: BrandingSettings = {
  appName: 'Vendor Onboarding',
  companyName: 'Hero FinCorp',
  primaryColor: '#174035',
  secondaryColor: '#FA4616',
  sidebarColor: '#174035',
  sidebarActiveColor: '#47EE40',
  tintColor: '#EDFFE8',
  fontFamily: 'Inter',
  loginTitle: 'Welcome back',
  loginSubtitle: 'Sign in to onboard and manage your vendors in one secure place.',
  loginBackgroundColor: '#174035',
  welcomeMessage: 'Track your vendor onboarding requests and manage their progress.',
  bannerTagline: 'Building Stronger Partnerships',
  emailSenderName: 'Hero FinCorp Vendor Onboarding',
  emailFromAddress: null,
  emailFooter: 'This is an automated message from the vendor onboarding platform.',
  customDomain: null,
  supportUrl: null,
};

/** `#RRGGBB` → [r, g, b]. */
export function hexToRgb(color: string): [number, number, number] {
  const v = color.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16)) as [number, number, number];
}

/** Relative luminance (WCAG 2.x). */
export function luminance(color: string): number {
  const [r, g, b] = hexToRgb(color).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** WCAG contrast ratio between two colours (1 to 21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Readable text colour on a background: white or near-black, whichever contrasts more. */
export function textOn(background: string): '#FFFFFF' | '#111827' {
  return contrastRatio(background, '#FFFFFF') >= contrastRatio(background, '#111827')
    ? '#FFFFFF'
    : '#111827';
}

/** Mixes `color` with `other` (0 = color, 1 = other). */
export function mix(color: string, other: string, amount: number): string {
  const a = hexToRgb(color);
  const b = hexToRgb(other);
  const out = a.map((c, i) => Math.round(c + (b[i]! - c) * amount));
  return `#${out.map((c) => c.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/**
 * Brand colour pairs that are hard to read (text or white on the colour), for the admin's warning.
 * A ratio under 3 fails WCAG for large text and controls.
 */
export function brandingContrastWarnings(b: BrandingSettings): string[] {
  const out: string[] = [];
  if (contrastRatio(b.primaryColor, '#FFFFFF') < 3)
    out.push('The primary colour is too light for white button text.');
  if (contrastRatio(b.sidebarColor, textOn(b.sidebarColor)) < 4.5)
    out.push('Sidebar text may be hard to read on the sidebar colour.');
  if (contrastRatio(b.sidebarActiveColor, textOn(b.sidebarActiveColor)) < 3)
    out.push('The active sidebar item may be hard to read.');
  if (contrastRatio(b.loginBackgroundColor, '#FFFFFF') < 3)
    out.push('Sign-in page text may be hard to read on its background colour.');
  return out;
}
