import type { Page } from '@playwright/test';
import { done, mockCompanion, sse } from '../companion-mock';
import { ASHA, expect, seed, test, type SeedProfile } from '../fixtures';

/**
 * Visual regression for the Expo screens through react-native-web (the
 * visible part of each screen: React Native scroll views scroll inside the
 * page). Linux Chromium baselines, as in ../visual.spec.ts.
 */
test.skip(process.platform !== 'linux' || !!process.env.SKIP_VISUAL, 'Visual baselines are captured on Linux Chromium (SKIP_VISUAL=1 skips them)');
test.use({ deviceScaleFactor: 1 });

const SHOTS: Array<{ name: string; path: string; ready: (page: Page) => Promise<void>; theme?: 'light' | 'dark'; language?: 'en' | 'hi'; profiles?: SeedProfile[] }> = [
  { name: 'today', path: '/', ready: (p) => expect(p.getByText('Thursday, 15 January 2026')).toBeVisible() },
  { name: 'today', path: '/', theme: 'dark', ready: (p) => expect(p.getByText('Thursday, 15 January 2026')).toBeVisible() },
  // Devanagari faces, taller line heights and the Hindi tab labels (spec §9). Baseline from the pinned container.
  { name: 'today', path: '/', language: 'hi', ready: (p) => expect(p.getByRole('heading', { level: 1 })).toBeVisible() },
  { name: 'calendar', path: '/calendar', ready: (p) => expect(p.getByText('January 2026', { exact: true })).toBeVisible() },
  { name: 'kundli', path: '/kundli', profiles: [ASHA], ready: (p) => expect(p.getByRole('img', { name: /^Rashi chart \(D1\)/ })).toBeVisible() },
  {
    name: 'companion',
    path: '/companion',
    ready: async (p) => {
      await p.getByRole('button', { name: 'When is the next Ekadashi?' }).click();
      await expect(p.getByText('Answered by claude-test')).toBeVisible();
    },
  },
];

for (const s of SHOTS) {
  const variant = `${s.theme ?? 'light'}${s.language === 'hi' ? '-hi' : ''}`;
  test(`visual (expo): ${s.name} (${variant})`, async ({ page, consoleErrors }) => {
    void consoleErrors;
    if (s.name === 'companion') {
      await mockCompanion(page, [{ body: sse(['text', { text: 'The next Ekadashi is Shukla Paksha Ekadashi on 2026-01-29.' }], done('claude-test')) }]);
    }
    await seed(page, { theme: s.theme ?? 'light', language: s.language ?? 'en' }, s.profiles);
    await page.goto(s.path);
    await s.ready(page);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(`${s.name}-${variant}.png`);
  });
}
