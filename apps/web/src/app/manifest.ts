import type { MetadataRoute } from 'next';
import { colors } from '@astro-guru/design-tokens';

/** Home-screen install: the brand icons come from packages/design-tokens/scripts/generate-icons.ts. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Astro Guru',
    short_name: 'Astro Guru',
    description: 'Daily Panchang, muhurat planning and Kundli with transparent, verified calculations.',
    start_url: '/',
    display: 'standalone',
    background_color: colors.light.background,
    theme_color: colors.light.background,
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
