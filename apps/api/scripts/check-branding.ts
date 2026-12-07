/**
 * White-label branding against a real database: defaults, save, validation, image upload (PNG
 * accepted, PDF / SVG / oversize refused, malware refused), reset, and the branded email.
 * The brand row is shared, so the script restores whatever was there before.
 * Run: corepack pnpm --filter @vop/api check:branding
 */
import { DEFAULT_BRANDING, brandingSettingsSchema } from '@vop/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { BrandingService } from '../src/branding/branding.service';

const prisma = new PrismaService();
const audits: string[] = [];
const audit = { append: async (e: { action: string }) => void audits.push(e.action) };
let infected = false;
const scan = {
  scan: async () => (infected ? { clean: false, signature: 'EICAR' } : { clean: true }),
};
const config = {
  api: { publicUrl: 'http://localhost:3001' },
  email: { from: 'VOP <no-reply@vop.local>' },
};
const svc = new BrandingService(prisma, audit as never, scan as never, config as never);
const actor = { id: '01TESTBRANDINGACTOR0000000', permissions: new Set(), roles: [] } as never;

let pass = 0;
let fail = 0;
const check = (label: string, ok: boolean, extra = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  — ' + extra : ''}`);
};
const err = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return 'no error';
  } catch (e) {
    return (e as Error).message;
  }
};
const fresh = () => ((svc as unknown as { cache: unknown }).cache = null);

// A 1x1 PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function main() {
  const before = await prisma.platformBranding.findUnique({ where: { id: 'default' } });
  try {
    await prisma.platformBranding.deleteMany({ where: { id: 'default' } });
    fresh();
    const d = await svc.get();
    check(
      'no brand saved -> the Hero FinCorp defaults',
      d.companyName === DEFAULT_BRANDING.companyName &&
        d.primaryColor === '#174035' &&
        d.version === 'default',
    );
    check(
      'no images yet',
      !d.assets.logo && !d.assets.favicon && !d.assets.loginImage && !d.assets.bannerImage,
    );

    const next = brandingSettingsSchema.parse({
      ...DEFAULT_BRANDING,
      appName: 'ABC Vendor Portal',
      companyName: 'ABC Industries',
      primaryColor: '#1d4ed8',
      customDomain: 'vendors.abc.example',
      emailFromAddress: 'vendors@abc.example',
    });
    const saved = await svc.update(actor, next);
    check(
      'save -> the new brand is read back',
      saved.appName === 'ABC Vendor Portal' && saved.primaryColor === '#1D4ED8',
    );
    check('the change is audited with what changed', audits.includes('branding.update'));

    check(
      'a bad colour is refused by the schema',
      !brandingSettingsSchema.safeParse({ ...DEFAULT_BRANDING, primaryColor: 'green' }).success,
    );
    check(
      'a domain with https:// is refused',
      !brandingSettingsSchema.safeParse({ ...DEFAULT_BRANDING, customDomain: 'https://x.com' })
        .success,
    );
    check(
      'unknown fields are refused',
      !brandingSettingsSchema.safeParse({ ...DEFAULT_BRANDING, css: 'body{}' }).success,
    );

    const up = await svc.upload(actor, 'logo', PNG);
    check('PNG logo upload accepted', !!up.assets.logo && up.assets.logo.includes(up.version));
    const img = await svc.asset('logo');
    check(
      'the logo is served back as image/png',
      img?.type === 'image/png' && img.data.equals(PNG),
    );
    check(
      'a PDF is refused as a logo',
      /PNG or JPG/.test(await err(() => svc.upload(actor, 'logo', Buffer.from('%PDF-1.4 x')))),
    );
    check(
      'an SVG is refused (scripts)',
      /PNG or JPG/.test(
        await err(() => svc.upload(actor, 'favicon', Buffer.from('<svg onload="x"/>'))),
      ),
    );
    check(
      'an oversize favicon is refused',
      /at most/.test(await err(() => svc.upload(actor, 'favicon', Buffer.alloc(200 * 1024, 1)))),
    );
    infected = true;
    check(
      'a file failing the malware scan is refused and audited',
      /malware/.test(await err(() => svc.upload(actor, 'loginImage', PNG))) &&
        audits.includes('branding.asset_rejected_malware'),
    );
    infected = false;

    const html = await svc.emailHtml({
      heading: 'ABC Vendor Portal',
      message: 'Case <b>approved</b>',
      link: '/cases/1',
    });
    check('email uses the brand colour', html.includes('#1D4ED8'));
    check('email links to the client domain', html.includes('https://vendors.abc.example/cases/1'));
    check(
      'email shows the uploaded logo',
      html.includes('https://vendors.abc.example/api/v1/branding/asset/logo'),
    );
    check(
      'email escapes the message',
      html.includes('Case &#60;b&#62;approved') && !html.includes('<b>approved'),
    );
    check(
      'sender uses the brand name and address',
      (await svc.sender()) === '"Hero FinCorp Vendor Onboarding" <vendors@abc.example>',
    );

    const reset = await svc.reset(actor);
    check(
      'reset -> defaults again',
      reset.appName === DEFAULT_BRANDING.appName && reset.primaryColor === '#174035',
    );
    check('reset keeps uploaded images', !!reset.assets.logo);
    const removed = await svc.removeAsset(actor, 'logo');
    check('remove image -> gone', !removed.assets.logo && (await svc.asset('logo')) === null);
  } finally {
    // Put back what was there before.
    await prisma.platformBranding.deleteMany({ where: { id: 'default' } });
    if (before) await prisma.platformBranding.create({ data: before as never });
    fresh();
    console.log(
      `\n${pass} passed, ${fail} failed; brand restored: ${before ? 'previous row' : 'none (defaults)'}`,
    );
    await prisma.$disconnect();
  }
}
main().catch((e: unknown) => {
  console.error(String(e).split('\n').slice(0, 12).join('\n'));
  process.exit(1);
});
