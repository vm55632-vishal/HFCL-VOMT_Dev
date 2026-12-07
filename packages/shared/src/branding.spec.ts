import {
  DEFAULT_BRANDING,
  brandingContrastWarnings,
  brandingSettingsSchema,
  contrastRatio,
  mix,
  textOn,
} from './branding';
import { PERMISSIONS } from './permissions';
import { ROLES, RoleKey } from './roles';

describe('branding', () => {
  it('the defaults are a valid brand', () => {
    expect(brandingSettingsSchema.safeParse(DEFAULT_BRANDING).success).toBe(true);
  });

  it('only the product admin roles may change the branding', () => {
    const holders = Object.values(ROLES)
      .filter((r) => r.permissions.includes(PERMISSIONS.BrandingManage))
      .map((r) => r.key)
      .sort();
    expect(holders).toEqual([RoleKey.PlatformAdmin, RoleKey.SuperAdmin].sort());
  });

  it('normalises colours and refuses anything else', () => {
    const ok = brandingSettingsSchema.parse({ ...DEFAULT_BRANDING, primaryColor: '#1d4ed8' });
    expect(ok.primaryColor).toBe('#1D4ED8');
    for (const bad of ['red', '#12345', 'url(x)', '#1d4ed8; background:url(x)']) {
      expect(
        brandingSettingsSchema.safeParse({ ...DEFAULT_BRANDING, primaryColor: bad }).success,
      ).toBe(false);
    }
  });

  it('accepts a bare domain and an https or email support link only', () => {
    const parse = (v: object) =>
      brandingSettingsSchema.safeParse({ ...DEFAULT_BRANDING, ...v }).success;
    expect(parse({ customDomain: 'vendors.client.com' })).toBe(true);
    expect(parse({ customDomain: 'https://vendors.client.com' })).toBe(false);
    expect(parse({ supportUrl: 'https://help.client.com' })).toBe(true);
    expect(parse({ supportUrl: 'help@client.com' })).toBe(true);
    expect(parse({ supportUrl: 'javascript:alert(1)' })).toBe(false);
  });

  it('picks readable text and warns about weak contrast', () => {
    expect(textOn('#174035')).toBe('#FFFFFF');
    expect(textOn('#47EE40')).toBe('#111827');
    expect(textOn('#FFE066')).toBe('#111827');
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 0);
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(brandingContrastWarnings(DEFAULT_BRANDING)).toEqual([]);
    expect(brandingContrastWarnings({ ...DEFAULT_BRANDING, primaryColor: '#FFE066' })).toHaveLength(
      1,
    );
  });
});
