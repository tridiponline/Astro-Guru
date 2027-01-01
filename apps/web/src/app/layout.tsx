import type { Metadata, Viewport } from 'next';
import { AppStoreProvider } from '@/lib/store';
import { AppShell } from '@/components/AppShell';
// Bundled fonts (SIL OFL 1.1), served with the app: no font CDN, and the same
// rendering on every machine. Only the unicode-range subsets a page uses load.
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/fraunces/wght.css';
import '@fontsource-variable/noto-sans-devanagari/wght.css';
import './tokens.css';
import '../styles/base.css';
import '../styles/layout.css';
import '../styles/components.css';
import '../styles/screens.css';
// Last: its forced-colours overrides must win over the sheets above.
import '../styles/forced-colors.css';

export const metadata: Metadata = {
  title: { default: 'Astro Guru — Panchang you can verify', template: '%s · Astro Guru' },
  description:
    'Daily Panchang, muhurat planning and Kundli with transparent, verified calculations (Lahiri ayanamsa, USNO/JPL-checked astronomy).',
  applicationName: 'Astro Guru',
};

export const viewport: Viewport = {
  // Lets env(safe-area-inset-*) keep the bottom tab bar clear of the iOS home indicator.
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FBF8F3' },
    { media: '(prefers-color-scheme: dark)', color: '#14121A' },
  ],
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en">
      <body>
        <AppStoreProvider>
          <AppShell>{children}</AppShell>
        </AppStoreProvider>
      </body>
    </html>
  );
}
