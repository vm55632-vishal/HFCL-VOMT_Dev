'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useBranding } from './BrandingProvider';

// Global footer with the brand and legal links. Hidden on the full-screen sign-in page.
export default function Footer() {
  const pathname = usePathname() ?? '';
  const { brand } = useBranding();
  if (pathname.startsWith('/sign-in')) return null;

  return (
    <footer className="footer">
      <span className="footer__brand">
        <strong>{brand.companyName}</strong>
        <span className="footer__sep" aria-hidden="true">
          |
        </span>
        {brand.appName}
      </span>
      <span className="footer__spacer" />
      <Link href="/privacy">Privacy Policy</Link>
      <span className="footer__sep" aria-hidden="true">
        |
      </span>
      <Link href="/terms">Terms of Service</Link>
    </footer>
  );
}
