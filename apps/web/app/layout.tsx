import type { Metadata, Viewport } from 'next';
import { DEFAULT_BRANDING } from '@vop/shared';
import './globals.css';
import './theme.css';
import './theme-density.css';
import './theme-case.css';
import { fontVariables } from './fonts';
import Sidebar from '../components/Sidebar';
import TopHeader from '../components/TopHeader';
import Footer from '../components/Footer';
import FormValidation from '../components/FormValidation';
import BrandingProvider from '../components/BrandingProvider';

export const metadata: Metadata = {
  title: `${DEFAULT_BRANDING.appName} · ${DEFAULT_BRANDING.companyName}`,
  description: 'Vendor onboarding platform',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: DEFAULT_BRANDING.sidebarColor,
};

// Before the first paint: the brand's colours and font from the last visit (lib/branding.ts keeps
// them up to date), so the page doesn't flash the default theme while the brand loads.
const PREPAINT = `try{var v=JSON.parse(localStorage.getItem('vop.branding.vars')||'null');if(v){var r=document.documentElement.style;for(var k in v){if(/^--brand-/.test(k))r.setProperty(k,v[k]);}}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PREPAINT }} />
      </head>
      <body>
        <BrandingProvider>
          <FormValidation />
          <div className="shell">
            <Sidebar />
            <div className="shell__main">
              <TopHeader />
              {children}
              <Footer />
            </div>
          </div>
        </BrandingProvider>
      </body>
    </html>
  );
}
