'use client';

import { brandAssetUrl } from '../lib/branding';
import { useBranding } from './BrandingProvider';

/**
 * The brand's logo: the uploaded image when there is one, otherwise a neutral mark with the
 * company name. `tone` is the background it sits on ("dark" = the sidebar / sign-in panel).
 */
export default function BrandLogo({
  tone = 'dark',
  size = 'md',
  showAppName = false,
}: {
  tone?: 'dark' | 'light';
  size?: 'sm' | 'md' | 'lg';
  showAppName?: boolean;
}) {
  const { brand } = useBranding();
  const src = brandAssetUrl(brand, 'logo');
  const words = brand.companyName.trim().split(/\s+/);
  return (
    <span className={`brandlogo brandlogo--${tone} brandlogo--${size}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- a runtime upload from the API
        <img className="brandlogo__img" src={src} alt={brand.companyName} />
      ) : (
        <>
          <svg className="brandlogo__mark" viewBox="0 0 40 40" aria-hidden="true">
            <rect width="40" height="40" rx="10" fill="var(--brand-sidebar-active)" />
            <path d="M11 27 19.5 12l3.6 6.2-4.9 8.8z" fill="var(--brand-sidebar)" />
            <path d="m21.3 27 4.9-8.8 3.8 8.8z" fill="var(--brand-secondary)" />
          </svg>
          {/* A two-word name stacks on two lines (e.g. HERO / FINCORP). */}
          <span className="brandlogo__name">
            {words.length === 2 ? (
              <>
                {words[0]}
                <br />
                {words[1]}
              </>
            ) : (
              brand.companyName
            )}
          </span>
        </>
      )}
      {showAppName && <span className="brandlogo__app">{brand.appName}</span>}
    </span>
  );
}
