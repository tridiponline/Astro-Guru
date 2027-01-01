/**
 * Renders every app icon from brand/mark.svg (original artwork; audit LIC-2)
 * with the repository's pinned Chromium, so the output does not depend on an
 * image library. Run after changing the mark:
 *
 *   npm run icons -w @astro-guru/design-tokens
 *
 * test/brand-assets.test.ts checks the sizes, the colour types the stores
 * require and that no template icon has come back.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { chromium } from '@playwright/test';
import { colors } from '../src/index';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const mark = readFileSync(resolve(here, '../brand/mark.svg'), 'utf8');
/** The mark's <defs> and <g>, without the comment and the outer <svg>. */
const inner = mark.slice(mark.indexOf('<defs>'), mark.lastIndexOf('</svg>'));

const CREAM = colors.light.background;
const INK = colors.dark.background;
const ACCENT = '#A34700';
const MOON = '#2F2A4A';

type Tone = 'colour' | 'dark' | 'white';
interface Icon {
  /** Output path from the repository root. */
  out: string;
  size: number;
  tone: Tone;
  /** Mark size relative to the canvas (1 = the 100-unit artwork fills it). */
  scale: number;
  /** Background: none (transparent), a full square, or a rounded square. */
  background: 'none' | 'square' | 'rounded';
  backgroundColour?: string;
}

const MOBILE = 'apps/mobile/assets/images';
const ICONS: Icon[] = [
  // Web: App Router serves app/icon.svg, app/apple-icon.png and app/favicon.ico.
  { out: 'apps/web/src/app/apple-icon.png', size: 180, tone: 'colour', scale: 0.86, background: 'square' },
  { out: `${MOBILE}/favicon.png`, size: 48, tone: 'colour', scale: 1.05, background: 'rounded' },
  // Web app manifest (app/manifest.ts): "any" icons, and a maskable one whose mark fits the
  // central 80% circle (radius 40 units) that launchers keep.
  { out: 'apps/web/public/icon-192.png', size: 192, tone: 'colour', scale: 1.05, background: 'rounded' },
  { out: 'apps/web/public/icon-512.png', size: 512, tone: 'colour', scale: 1.05, background: 'rounded' },
  { out: 'apps/web/public/icon-maskable-512.png', size: 512, tone: 'colour', scale: 0.8, background: 'square' },
  // iOS and the store listing: opaque, full bleed (the system rounds the corners).
  { out: `${MOBILE}/icon.png`, size: 1024, tone: 'colour', scale: 0.82, background: 'square' },
  // Android adaptive icon: the foreground must fit the central 66 of 108 dp (a circle of radius
  // 30.5 units); the farthest point of the mark is 38.8 units from its centre, so scale <= 0.78.
  { out: `${MOBILE}/android-icon-foreground.png`, size: 512, tone: 'colour', scale: 0.72, background: 'none' },
  { out: `${MOBILE}/android-icon-background.png`, size: 512, tone: 'colour', scale: 0, background: 'square' },
  { out: `${MOBILE}/android-icon-monochrome.png`, size: 432, tone: 'white', scale: 0.72, background: 'none' },
  // Splash image (the plugin draws the background colour); a lighter moon on the dark splash.
  { out: `${MOBILE}/splash-icon.png`, size: 1024, tone: 'colour', scale: 0.9, background: 'none' },
  { out: `${MOBILE}/splash-icon-dark.png`, size: 1024, tone: 'dark', scale: 0.9, background: 'none' },
  // Android status bar: white on transparent, 24 dp at xxxhdpi.
  { out: `${MOBILE}/notification-icon.png`, size: 96, tone: 'white', scale: 0.92, background: 'none' },
];
const FAVICON_SIZES = [16, 32, 48];

function toned(svg: string, tone: Tone): string {
  if (tone === 'white') return svg.replaceAll(ACCENT, '#FFFFFF').replaceAll(MOON, '#FFFFFF');
  if (tone === 'dark') return svg.replaceAll(ACCENT, colors.dark.accent).replaceAll(MOON, '#F2C46D');
  return svg;
}

function svgFor(icon: Omit<Icon, 'out'>): string {
  const bg = icon.backgroundColour ?? CREAM;
  const background =
    icon.background === 'square'
      ? `<rect width="100" height="100" fill="${bg}"/>`
      : icon.background === 'rounded'
        ? `<rect width="100" height="100" rx="22" fill="${bg}"/>`
        : '';
  // The artwork's visual centre is (50, 48.5).
  const body = icon.scale > 0 ? `<g transform="translate(50 50) scale(${icon.scale}) translate(-50 -48.5)">${toned(inner, icon.tone)}</g>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${icon.size}" height="${icon.size}" viewBox="0 0 100 100">${background}${body}</svg>`;
}

/** An .ico holding PNG images (supported by every current browser). */
function ico(pngs: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * pngs.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  let offset = header.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4);
    header.writeUInt16LE(32, e + 6);
    header.writeUInt32LE(data.length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...pngs.map((p) => p.data)]);
}

/**
 * Chromium's screenshots are RGBA; the App Store rejects an icon with an
 * alpha channel, so opaque icons are re-encoded as RGB (colour type 2).
 */
async function render(page: import('@playwright/test').Page, icon: Omit<Icon, 'out'>): Promise<Buffer> {
  await page.setViewportSize({ width: icon.size, height: icon.size });
  await page.setContent(`<!doctype html><body style="margin:0">${svgFor(icon)}</body>`);
  return page.screenshot({ omitBackground: icon.background !== 'square', clip: { x: 0, y: 0, width: icon.size, height: icon.size } });
}

async function opaque(page: import('@playwright/test').Page, png: Buffer): Promise<Buffer> {
  // Decode in the browser, drop alpha, and re-encode with a minimal RGB PNG writer.
  const rgb: number[] = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const out: number[] = [c.width, c.height];
    for (let i = 0; i < d.length; i += 4) out.push(d[i]!, d[i + 1]!, d[i + 2]!);
    return out;
  }, png.toString('base64'));
  const [w, h, ...px] = rgb as [number, number, ...number[]];
  return rgbPng(w, h, Uint8Array.from(px));
}

function rgbPng(width: number, height: number, px: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0;
    Buffer.from(px.buffer, px.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1);
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const icon of ICONS) {
    let png = await render(page, icon);
    if (icon.background === 'square') png = await opaque(page, png);
    writeFileSync(resolve(root, icon.out), png);
    console.log(`${icon.out} (${icon.size}×${icon.size})`);
  }
  const favicons = [];
  for (const size of FAVICON_SIZES) favicons.push({ size, data: await render(page, { size, tone: 'colour', scale: 1.05, background: 'rounded' }) });
  writeFileSync(resolve(root, 'apps/web/src/app/favicon.ico'), ico(favicons));
  console.log(`apps/web/src/app/favicon.ico (${FAVICON_SIZES.join(', ')})`);
  writeFileSync(resolve(root, 'apps/web/src/app/icon.svg'), `${svgFor({ size: 64, tone: 'colour', scale: 1.05, background: 'rounded' }).replace(' width="64" height="64"', '')}\n`);
  console.log('apps/web/src/app/icon.svg');
} finally {
  await browser.close();
}
