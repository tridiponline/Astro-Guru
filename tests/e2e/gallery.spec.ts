import type { Page } from '@playwright/test';
import { done, mockCompanion, sse } from './companion-mock';
import { ASHA, expect, seed, test, type SeedProfile } from './fixtures';
import { EXPO_PORT } from './ports';

/**
 * Screenshot gallery for design review (not a test): every web and Expo screen
 * at the fixed E2E time and place, written to docs/screenshots/<GALLERY>/.
 * Skipped unless GALLERY is set, e.g.
 *   GALLERY=after npx playwright test -c tests/e2e/playwright.config.ts gallery --project=desktop
 * Visual regression lives in visual.spec.ts; this only records what screens look like.
 */
const LABEL = process.env.GALLERY;
test.skip(!LABEL, 'Set GALLERY=<label> to capture the screenshot gallery');

const OUT = `docs/screenshots/${LABEL}`;
const EXPO = `http://localhost:${EXPO_PORT}`;

type Shot = {
  name: string;
  path: string;
  ready: (page: Page) => Promise<unknown>;
  theme?: 'light' | 'dark';
  language?: 'en' | 'hi';
  profiles?: SeedProfile[];
  act?: (page: Page) => Promise<void>;
};

const answer = (page: Page) =>
  mockCompanion(page, [
    {
      body: sse(
        ['text', { text: 'Today is Krishna Paksha Dwadashi until 20:16, then Trayodashi.\n- Abhijit Muhurta: 11:45–12:28\n- Labh Choghadiya: 12:07–13:27' }],
        done('claude-test'),
      ),
    },
  ]);

const ask = async (page: Page) => {
  await page.getByLabel('Your question').fill('What is today like?');
  await page.getByLabel('Your question').press('Enter');
  await expect(page.getByText('Answered by claude-test')).toBeVisible();
};

const findTimes = async (page: Page) => {
  await page.getByLabel('Search over').selectOption('7');
  await page.getByRole('button', { name: 'Find times' }).click();
  await expect(page.locator('.muhurat-window').first()).toBeVisible();
};

const WEB: Shot[] = [
  { name: 'today', path: '/', ready: (p) => p.locator('table').first().waitFor() },
  { name: 'today', path: '/', theme: 'dark', ready: (p) => p.locator('table').first().waitFor() },
  { name: 'today', path: '/', language: 'hi', ready: (p) => p.locator('table').first().waitFor() },
  { name: 'calendar', path: '/calendar', ready: (p) => p.locator('table.month').waitFor() },
  { name: 'muhurat', path: '/muhurat', ready: (p) => p.locator('form').first().waitFor() },
  { name: 'muhurat-results', path: '/muhurat', ready: (p) => p.locator('form').first().waitFor(), act: findTimes },
  { name: 'kundli-empty', path: '/kundli', ready: (p) => p.locator('form').first().waitFor() },
  { name: 'kundli', path: '/kundli', profiles: [ASHA], ready: (p) => p.locator('figure').first().waitFor() },
  { name: 'companion', path: '/companion', profiles: [ASHA], ready: (p) => p.locator('form').first().waitFor(), act: ask },
  { name: 'settings', path: '/settings', ready: (p) => p.locator('#data').waitFor() },
  { name: 'about', path: '/about', ready: (p) => p.locator('#about-glossary').waitFor() },
];

const EXPO_SHOTS: Shot[] = [
  { name: 'today', path: '/', ready: (p) => expect(p.getByText('Thursday, 15 January 2026')).toBeVisible() },
  { name: 'today', path: '/', theme: 'dark', ready: (p) => expect(p.getByText('Thursday, 15 January 2026')).toBeVisible() },
  // Devanagari faces and the tab labels' room below the baseline (MOBILE-11).
  { name: 'today', path: '/', language: 'hi', ready: (p) => expect(p.getByRole('heading', { level: 1 })).toBeVisible() },
  { name: 'calendar', path: '/calendar', ready: (p) => expect(p.getByText('January 2026', { exact: true })).toBeVisible() },
  { name: 'muhurat', path: '/muhurat', ready: (p) => p.getByRole('button', { name: 'Find times' }).waitFor() },
  { name: 'kundli', path: '/kundli', profiles: [ASHA], ready: (p) => expect(p.getByRole('img', { name: /^Rashi chart \(D1\)/ })).toBeVisible() },
  { name: 'kundli', path: '/kundli', theme: 'dark', profiles: [ASHA], ready: (p) => expect(p.getByRole('img', { name: /^Rashi chart \(D1\)/ })).toBeVisible() },
  {
    name: 'companion',
    path: '/companion',
    profiles: [ASHA],
    ready: async (p) => {
      await p.getByRole('button', { name: 'When is the next Ekadashi?' }).click();
      await expect(p.getByText('Answered by claude-test')).toBeVisible();
    },
  },
  { name: 'settings', path: '/settings', ready: (p) => p.getByText('Settings').first().waitFor() },
  { name: 'settings', path: '/settings', language: 'hi', ready: (p) => p.getByRole('heading', { level: 1 }).waitFor() },
  { name: 'about', path: '/about', ready: (p) => p.getByText('Accuracy').first().waitFor() },
];

const fileName = (s: Shot) => `${s.name}-${s.theme ?? 'light'}${s.language === 'hi' ? '-hi' : ''}.png`;

async function shoot(page: Page, s: Shot, base: string, file: string, fullPage: boolean) {
  if (s.name === 'companion') await answer(page);
  await seed(page, { theme: s.theme ?? 'light', language: s.language ?? 'en' }, s.profiles);
  await page.goto(`${base}${s.path}`);
  await s.ready(page);
  await s.act?.(page);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: `${OUT}/${file}`, fullPage, animations: 'disabled', caret: 'hide' });
}

test.describe('web desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  for (const s of WEB) {
    test(`gallery web desktop ${fileName(s)}`, async ({ page }) => shoot(page, s, '', `web-desktop-${fileName(s)}`, true));
  }
});

test.describe('web phone', () => {
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  for (const s of WEB) {
    test(`gallery web phone ${fileName(s)}`, async ({ page }) => shoot(page, s, '', `web-phone-${fileName(s)}`, true));
  }
});

test.describe('expo web', () => {
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  for (const s of EXPO_SHOTS) {
    test(`gallery expo ${fileName(s)}`, async ({ page }) => shoot(page, s, EXPO, `expo-${fileName(s)}`, false));
  }
});
