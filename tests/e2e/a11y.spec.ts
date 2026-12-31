import type { Page } from '@playwright/test';
import { ASHA, expectNoAxeViolations, seed, test, expect, type SeedProfile } from './fixtures';

const ROUTES: Array<{ path: string; ready: string; profiles?: SeedProfile[]; act?: (page: Page) => Promise<void> }> = [
  { path: '/', ready: 'table' },
  { path: '/calendar', ready: 'table.month' },
  { path: '/settings', ready: '#data' },
  { path: '/about', ready: '#about-glossary' },
  {
    path: '/muhurat',
    ready: 'form',
    // Scan the results too, with the "more filters" disclosure open.
    act: async (page) => {
      await page.locator('details.disclosure > summary').click();
      await page.locator('button[type="submit"]').click();
      await page.locator('.muhurat-window').first().waitFor();
    },
  },
  // The empty state is the profile form; with a profile, scan the charts and the open dasha periods.
  { path: '/kundli', ready: 'form' },
  { path: '/kundli', ready: 'figure', profiles: [ASHA] },
];

for (const theme of ['light', 'dark'] as const) {
  for (const language of ['en', 'hi'] as const) {
    for (const r of ROUTES) {
      const label = r.profiles ? `${r.path} with a profile` : r.path;
      test(`axe: ${label} (${theme}, ${language}) @mobile`, async ({ page, consoleErrors }) => {
        void consoleErrors;
        await seed(page, { theme, language }, r.profiles);
        await page.goto(r.path);
        await page.locator(r.ready).first().waitFor();
        await r.act?.(page);
        await expect(page.locator('html')).toHaveAttribute('lang', language);
        await expectNoAxeViolations(page);
      });
    }
  }
}

test('axe: place onboarding', async ({ page }) => {
  await seed(page, { place: null });
  await page.goto('/');
  await page.getByRole('combobox').fill('Lon');
  await page.getByRole('option').first().waitFor();
  await expectNoAxeViolations(page);
});

test('keyboard: skip link moves focus to main content', async ({ page }) => {
  await seed(page);
  await page.goto('/about');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});
