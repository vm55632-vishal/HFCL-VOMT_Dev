import { Inter, Lato, Montserrat, Nunito_Sans, Open_Sans, Poppins, Roboto } from 'next/font/google';

/**
 * The fonts a brand may choose (BRAND_FONTS in @vop/shared). next/font downloads them when the app
 * is built and serves them from this site, so browsers never call a font server. Each one only
 * exposes a CSS variable; the brand picks which variable the page uses (lib/branding.ts), and the
 * browser only downloads the files of the font actually in use.
 */
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const poppins = Poppins({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-poppins',
  display: 'swap',
});
const roboto = Roboto({
  subsets: ['latin'],
  weight: ['400', '500', '700'],
  variable: '--font-roboto',
  display: 'swap',
});
const openSans = Open_Sans({ subsets: ['latin'], variable: '--font-open-sans', display: 'swap' });
const nunitoSans = Nunito_Sans({
  subsets: ['latin'],
  variable: '--font-nunito-sans',
  display: 'swap',
});
const lato = Lato({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-lato',
  display: 'swap',
});
const montserrat = Montserrat({
  subsets: ['latin'],
  variable: '--font-montserrat',
  display: 'swap',
});

/** Class names that define every font variable; put them on <html>. */
export const fontVariables = [inter, poppins, roboto, openSans, nunitoSans, lato, montserrat]
  .map((f) => f.variable)
  .join(' ');
