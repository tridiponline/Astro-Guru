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

/**
 * Forced colours (Windows High Contrast, docs/DESIGN.md §6). The browser drops
 * author backgrounds and box-shadows there, so the current-page markers, the
 * calendar's today circle and the now-row bar are redrawn with system colours.
 * Each must resolve to Highlight, which differs from the Canvas behind it.
 */
const systemColours = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.cssText = 'background: Highlight; color: Canvas';
    document.body.append(probe);
    const s = getComputedStyle(probe);
    const out = { highlight: s.backgroundColor, canvas: s.color };
    probe.remove();
    return out;
  });

for (const colorScheme of ['light', 'dark'] as const) {
  test(`forced colours keep the current page, today and now visible (${colorScheme} palette)`, async ({ page, consoleErrors }) => {
    void consoleErrors;
    await seed(page);
    await page.emulateMedia({ forcedColors: 'active', colorScheme });

    // Below 64rem: the active tab's pill, today's circle (with its number readable) and the now row.
    await page.setViewportSize({ width: 412, height: 900 });
    await page.goto('/calendar');
    await page.locator('table.month').waitFor();
    const { highlight, canvas } = await systemColours(page);
    expect(highlight).not.toBe(canvas);
    const pill = page.getByRole('navigation', { name: 'Main' }).locator('[aria-current="page"] .app-nav__icon');
    await expect(pill).toHaveCSS('background-color', highlight);
    const today = page.locator('.month__today .month__day');
    await expect(today).toHaveCSS('background-color', highlight);
    // Without this, Chromium paints a Canvas backplate over the number.
    await expect(today).toHaveCSS('forced-color-adjust', 'none');

    await page.goto('/');
    const nowRow = page.locator('#sec-periods tr.is-now');
    await expect(nowRow).toHaveCount(1);
    await expect(nowRow).toHaveCSS('outline-style', 'solid');
    await expect(nowRow).toHaveCSS('outline-color', highlight);
    await expect(nowRow).toHaveCSS('outline-width', '2px');

    // 64rem and above: the underline under the current header item.
    await page.setViewportSize({ width: 1280, height: 800 });
    const current = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Today' });
    const underline = await current.evaluate((el) => {
      const s = getComputedStyle(el, '::after');
      return { content: s.content, background: s.backgroundColor, height: s.height };
    });
    expect(underline).toEqual({ content: '""', background: highlight, height: '2px' });
  });
}
