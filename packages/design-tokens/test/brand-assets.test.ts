/**
 * The app icons are rendered from brand/mark.svg by scripts/generate-icons.ts
 * (audit LIC-2: the app used to ship the Next.js and Expo template icons).
 * These checks keep the store requirements and stop a template icon coming back.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p: string) => readFileSync(resolve(root, p));
const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** sha256 of the icons the Next.js and Expo templates ship. */
const TEMPLATE_ICONS = new Set([
  'c28fdd2a4f31e2dc64f653962286da5c82a4cdfc518b242d32812c624e9a19a4', // Next.js favicon.ico
  '119462bb78eb240a65c869fc067ee599639b3cb5a41953f25c07b17d2a8c7e0f', // Expo icon.png
  '9e3d0315a33c6799de601dd34cd8bf8cc3a8d16f3bf75592baec2ceb7240b391', // Expo android-icon-foreground.png
  'fb139c2dee362ebf2070e23b96da6fc0d43f8492de38b8af1fd7223e19b5861d', // Expo android-icon-background.png
  '6371fc2c12e33ad2215a86c281db3d682a81bebe7c957a842c13b8bf00cceb83', // Expo android-icon-monochrome.png
  '5f4c0a732b6325bf4071d9124d2ae67e037cb24fcc9c482ef82bea742109a3b8', // Expo splash-icon.png
  'a4e030697a7571b3e95d31860e4da55d2f98e5e861e2b55e414f45a8556828ba', // Expo favicon.png
]);

/** Width, height and PNG colour type (2 = RGB, 6 = RGBA) from the IHDR chunk. */
function pngHeader(b: Buffer) {
  expect(b.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  expect(b.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20), colourType: b[25] };
}

const M = 'apps/mobile/assets/images';
const PNGS: { path: string; size: number; alpha: boolean }[] = [
  // The App Store rejects an app icon with an alpha channel.
  { path: `${M}/icon.png`, size: 1024, alpha: false },
  { path: `${M}/android-icon-foreground.png`, size: 512, alpha: true },
  { path: `${M}/android-icon-background.png`, size: 512, alpha: false },
  { path: `${M}/android-icon-monochrome.png`, size: 432, alpha: true },
  { path: `${M}/splash-icon.png`, size: 1024, alpha: true },
  { path: `${M}/splash-icon-dark.png`, size: 1024, alpha: true },
  // Android status-bar icons must be white on transparent.
  { path: `${M}/notification-icon.png`, size: 96, alpha: true },
  { path: `${M}/favicon.png`, size: 48, alpha: true },
  { path: 'apps/web/src/app/apple-icon.png', size: 180, alpha: false },
  { path: 'apps/web/public/icon-192.png', size: 192, alpha: true },
  { path: 'apps/web/public/icon-512.png', size: 512, alpha: true },
  // Maskable icons must fill the whole square.
  { path: 'apps/web/public/icon-maskable-512.png', size: 512, alpha: false },
];

describe('brand assets', () => {
  it.each(PNGS)('$path is $size px square with the right colour type', ({ path, size, alpha }) => {
    const h = pngHeader(read(path));
    expect([h.width, h.height]).toEqual([size, size]);
    expect(h.colourType).toBe(alpha ? 6 : 2);
  });

  it('no template icon is shipped', () => {
    const files = [...PNGS.map((p) => p.path), 'apps/web/src/app/favicon.ico', 'apps/web/src/app/icon.svg'];
    const shipped = files.filter((f) => TEMPLATE_ICONS.has(sha256(read(f))));
    expect(shipped).toEqual([]);
  });

  it('favicon.ico holds 16, 32 and 48 px PNG images', () => {
    const ico = read('apps/web/src/app/favicon.ico');
    expect([ico.readUInt16LE(0), ico.readUInt16LE(2)]).toEqual([0, 1]);
    const count = ico.readUInt16LE(4);
    const sizes = Array.from({ length: count }, (_, i) => {
      const e = 6 + 16 * i;
      const offset = ico.readUInt32LE(e + 12);
      const png = pngHeader(ico.subarray(offset, offset + ico.readUInt32LE(e + 8)));
      expect(png.width).toBe(ico[e]);
      return png.width;
    });
    expect(sizes).toEqual([16, 32, 48]);
  });

  it('icon.svg is the brand mark', () => {
    const svg = read('apps/web/src/app/icon.svg').toString('utf8');
    const mark = read('packages/design-tokens/brand/mark.svg').toString('utf8');
    for (const shape of mark.match(/<(path|line|circle) [^>]+>/g) ?? []) expect(svg).toContain(shape.replace('/>', ''));
  });

  it('every image app.json names exists', () => {
    const json = read('apps/mobile/app.json').toString('utf8');
    const paths = [...json.matchAll(/"(\.\/assets\/[^"]+)"/g)].map((m) => m[1]!);
    expect(paths).toContain('./assets/images/notification-icon.png');
    expect(paths).toContain('./assets/images/splash-icon-dark.png');
    expect(paths.filter((p) => !existsSync(resolve(root, 'apps/mobile', p)))).toEqual([]);
  });
});
