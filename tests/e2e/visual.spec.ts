import type { Page } from '@playwright/test';
import { done, mockCompanion, sse } from './companion-mock';
import { ASHA, expect, seed, test, type SeedProfile } from './fixtures';

/**
 * Visual regression: full-page screenshots of every web screen at a fixed
 * time and place, compared with the baselines in __screenshots__/.
 * Baselines were captured in the Claude Code cloud image: Linux, the
 * Chromium of Playwright 1.63.0, and `system-ui` resolving to Inter. The web
 * uses system font stacks, so a machine with other fonts (macOS, a stock
 * Ubuntu CI runner) renders differently: run there with SKIP_VISUAL=1, or
 * capture baselines for that environment instead.
 * After an intended visual change: `npm run test:e2e -- visual --update-snapshots`
 * and review the new images before committing them.
 */
test.skip(process.platform !== 'linux' || !!process.env.SKIP_VISUAL, 'Visual baselines are captured on Linux Chromium (SKIP_VISUAL=1 skips them)');

type Shot = {
  name: string;
  path: string;
  ready: string;
  theme?: 'light' | 'dark';
  language?: 'en' | 'hi';
  profiles?: SeedProfile[];
  chartStyle?: 'north' | 'south';
  act?: (page: Page) => Promise<void>;
};

const askOnce = async (page: Page) => {
  await mockCompanion(page, [
    { body: sse(['text', { text: 'Today is Krishna Paksha Dwadashi until 20:16, then Trayodashi.\n- Abhijit Muhurta: 11:45–12:28\n- Labh Choghadiya: 12:07–13:27' }], done('claude-test')) },
  ]);
};

const SHOTS: Shot[] = [
  { name: 'today', path: '/', ready: 'table' },
  { name: 'today', path: '/', ready: 'table', theme: 'dark', language: 'hi' },
  { name: 'calendar', path: '/calendar', ready: 'table.month' },
  {
    name: 'muhurat-results',
    path: '/muhurat',
    ready: 'form',
    act: async (page) => {
      await page.getByLabel('Search over').selectOption('7');
      await page.getByRole('button', { name: 'Find times' }).click();
      await expect(page.locator('.muhurat-window')).toHaveCount(13);
    },
  },
  { name: 'kundli-form', path: '/kundli', ready: 'form' },
  { name: 'kundli-north', path: '/kundli', ready: 'figure', profiles: [ASHA] },
  { name: 'kundli-south', path: '/kundli', ready: 'figure', profiles: [ASHA], theme: 'dark', chartStyle: 'south' },
  {
    name: 'companion',
    path: '/companion',
    ready: 'form',
    profiles: [ASHA],
    act: async (page) => {
      await page.getByLabel('Your question').fill('What is today like?');
      await page.getByLabel('Your question').press('Enter');
      await expect(page.getByText('Answered by claude-test')).toBeVisible();
    },
  },
  { name: 'settings', path: '/settings', ready: '#data' },
  { name: 'about', path: '/about', ready: '#about-glossary' },
];

async function capture(page: Page, s: Shot, prefix = '') {
  if (s.name === 'companion') await askOnce(page);
  await seed(page, { theme: s.theme ?? 'light', language: s.language ?? 'en', chartStyle: s.chartStyle ?? 'north' }, s.profiles);
  await page.goto(s.path);
  await page.locator(s.ready).first().waitFor();
  await s.act?.(page);
  await page.evaluate(() => document.fonts.ready);
  const file = `${prefix}${s.name}-${s.theme ?? 'light'}${s.language === 'hi' ? '-hi' : ''}.png`;
  await expect(page).toHaveScreenshot(file, { fullPage: true });
}

test.describe('desktop', () => {
  for (const s of SHOTS) {
    test(`visual: ${s.name} (${s.theme ?? 'light'}${s.language === 'hi' ? ', hi' : ''})`, async ({ page, consoleErrors }) => {
      void consoleErrors;
      await capture(page, s);
    });
  }
});

test.describe('phone width', () => {
  // A phone-sized layout at 1× pixels keeps the baselines small.
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  for (const s of SHOTS.filter((x) => ['today', 'kundli-north', 'muhurat-results', 'companion'].includes(x.name) && !x.theme)) {
    test(`visual (phone): ${s.name}`, async ({ page, consoleErrors }) => {
      void consoleErrors;
      await capture(page, s, 'phone-');
    });
  }
});
