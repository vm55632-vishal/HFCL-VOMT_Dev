import {
  DEFAULT_BRANDING,
  mix,
  textOn,
  type BrandAsset,
  type Branding,
  type BrandFont,
} from '@vop/shared';
import { API_BASE } from './api';

/**
 * The white-label brand on the web side: fetched from the API (public), cached in the browser so
 * the next visit paints in the right colours straight away, and applied as CSS variables, the
 * page title, the favicon and the font. See packages/shared/src/branding.ts for the settings.
 */

export const BRAND_CACHE_KEY = 'vop.branding';
/** The brand's CSS variables, cached for the pre-paint script in the root layout. */
export const BRAND_VARS_KEY = 'vop.branding.vars';

export const DEFAULT_BRAND: Branding = {
  ...DEFAULT_BRANDING,
  version: 'default',
  assets: { logo: null, favicon: null, loginImage: null, bannerImage: null },
};

/** The CSS variable each approved font is self-hosted under (see app/fonts.ts). */
export const FONT_VARS: Record<BrandFont, string> = {
  Inter: 'var(--font-inter)',
  Poppins: 'var(--font-poppins)',
  Roboto: 'var(--font-roboto)',
  'Open Sans': 'var(--font-open-sans)',
  'Nunito Sans': 'var(--font-nunito-sans)',
  Lato: 'var(--font-lato)',
  Montserrat: 'var(--font-montserrat)',
  System: 'ui-sans-serif',
};

/** The CSS variables a brand sets (also used by the pre-paint script in the root layout). */
export function brandVars(
  b: Pick<Branding, keyof typeof DEFAULT_BRANDING>,
): Record<string, string> {
  const p = b.primaryColor;
  return {
    '--brand-primary': p,
    '--brand-primary-hover': mix(p, '#000000', 0.16),
    // Soft surfaces (pills, table headers, banners) come from the brand's tint.
    '--brand-primary-quiet': b.tintColor,
    '--brand-primary-soft': mix(b.tintColor, b.sidebarActiveColor, 0.28),
    '--brand-tint': b.tintColor,
    '--brand-tint-deep': mix(b.tintColor, b.sidebarActiveColor, 0.14),
    '--brand-on-primary': textOn(p),
    '--brand-secondary': b.secondaryColor,
    '--brand-secondary-quiet': mix(b.secondaryColor, '#FFFFFF', 0.88),
    '--brand-sidebar': b.sidebarColor,
    '--brand-sidebar-deep': mix(b.sidebarColor, '#000000', 0.22),
    '--brand-sidebar-text': textOn(b.sidebarColor),
    '--brand-sidebar-active': b.sidebarActiveColor,
    // Dark text on a light active item uses the sidebar colour (e.g. deep green on fresh green).
    '--brand-on-sidebar-active':
      textOn(b.sidebarActiveColor) === '#FFFFFF' ? '#FFFFFF' : b.sidebarColor,
    '--brand-login-bg': b.loginBackgroundColor,
    '--brand-login-deep': mix(b.loginBackgroundColor, '#000000', 0.3),
    '--brand-font': `${FONT_VARS[b.fontFamily] ?? FONT_VARS.Inter}, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif`,
  };
}

/** Full URL of an uploaded brand image, or null. */
/**
 * Built-in images of the default (Hero FinCorp) brand, served from public/assets. They are used
 * only while nothing is uploaded and the brand is still Hero FinCorp, so another client never
 * sees them.
 */
export const BUILT_IN_ASSETS: Partial<Record<BrandAsset, string>> = {
  logo: '/assets/hero-fincorp-logo.png',
  bannerImage: '/assets/hero-fincorp-banner.png',
};

/** URL of an uploaded brand image (`builtIn` false), or else the built-in default; null if none. */
export function brandAssetUrl(
  b: Branding,
  kind: BrandAsset,
  { builtIn = true }: { builtIn?: boolean } = {},
): string | null {
  const path = b.assets?.[kind];
  if (path) return `${API_BASE}/${path}`;
  return builtIn && b.companyName === DEFAULT_BRANDING.companyName
    ? (BUILT_IN_ASSETS[kind] ?? null)
    : null;
}

export function readCachedBrand(): Branding | null {
  try {
    const raw = localStorage.getItem(BRAND_CACHE_KEY);
    return raw ? ({ ...DEFAULT_BRAND, ...JSON.parse(raw) } as Branding) : null;
  } catch {
    return null;
  }
}

export function cacheBrand(b: Branding) {
  try {
    localStorage.setItem(BRAND_CACHE_KEY, JSON.stringify(b));
  } catch {
    /* storage blocked: the brand is just fetched again next time */
  }
}

export async function fetchBrand(): Promise<Branding> {
  const res = await fetch(`${API_BASE}/branding`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Branding ${res.status}`);
  return { ...DEFAULT_BRAND, ...((await res.json()) as Branding) };
}

/** Applies a brand to the page: colours, font, tab title and favicon. */
export function applyBrand(b: Branding) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const vars = brandVars(b);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  try {
    localStorage.setItem(BRAND_VARS_KEY, JSON.stringify(vars));
  } catch {
    /* storage blocked */
  }
  // "Page · App" titles keep their page part; a bare title becomes the brand.
  const suffix = `${b.appName} · ${b.companyName}`;
  if (!document.title.includes(b.appName)) document.title = suffix;
  const favicon = brandAssetUrl(b, 'favicon');
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"][data-brand]');
  if (favicon) {
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      link.setAttribute('data-brand', '');
      document.head.appendChild(link);
    }
    link.href = favicon;
  } else link?.remove();
}

/** "Good morning" / "Good afternoon" / "Good evening" for the local time. */
export function greeting(now = new Date()): string {
  const h = now.getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
