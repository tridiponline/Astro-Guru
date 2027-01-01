import type { Locator, Page } from '@playwright/test';
import { ASHA, expect, expectNoAxeViolations, seed, test } from './fixtures';

/** Navigation "Quiet Sky" (docs/DESIGN.md §2): one nav element, a header row on desktop, a bottom tab bar below 64rem. */
const LABELS = {
  en: { nav: 'Main', primary: ['Today', 'Calendar', 'Muhurat', 'Kundli', 'Companion'], settings: 'Settings', about: 'About' },
  hi: { nav: 'मुख्य', primary: ['आज', 'कैलेंडर', 'मुहूर्त', 'कुंडली', 'सहायक'], settings: 'सेटिंग्स', about: 'परिचय' },
} as const;

const boxesOf = (links: Locator) =>
  links.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      const label = el.querySelector('.app-nav__label');
      const lr = label?.getBoundingClientRect();
      return {
        top: Math.round(r.top),
        left: r.left,
        right: r.right,
        width: r.width,
        height: r.height,
        labelHeight: lr?.height ?? 0,
        labelLineHeight: label ? parseFloat(getComputedStyle(label).lineHeight) : 0,
        labelClipped: label ? label.scrollWidth > label.clientWidth + 1 : false,
      };
    }),
  );

const scrollWidth = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth);

for (const language of ['en', 'hi'] as const) {
  test(`phone: five tabs in one bottom row, Settings as a header link (${language}) @mobile`, async ({ page, consoleErrors }) => {
    void consoleErrors;
    const l = LABELS[language];
    await seed(page, { language });
    for (const width of [320, 360, 375, 412]) {
      await page.setViewportSize({ width, height: 760 });
      await page.goto('/calendar');
      const nav = page.getByRole('navigation', { name: l.nav });
      const links = nav.getByRole('link');
      // Settings and About leave the list below 64rem; the five sections remain.
      await expect(links).toHaveText([...l.primary]);
      await expect(nav.getByRole('link', { name: l.primary[1] })).toHaveAttribute('aria-current', 'page');

      const boxes = await boxesOf(links);
      expect(new Set(boxes.map((b) => b.top)).size, `one row at ${width}px`).toBe(1);
      for (const b of boxes) {
        expect(b.left).toBeGreaterThanOrEqual(0);
        expect(b.right).toBeLessThanOrEqual(width);
        expect(b.width, 'target at least 44px wide').toBeGreaterThanOrEqual(44);
        expect(b.height, 'target at least 44px tall').toBeGreaterThanOrEqual(44);
        expect(b.labelHeight, `label on one line at ${width}px`).toBeLessThanOrEqual(b.labelLineHeight + 1);
        expect(b.labelClipped, `label not truncated at ${width}px`).toBe(false);
      }
      // The bar sits at the bottom of the viewport.
      const bar = (await nav.boundingBox())!;
      expect(Math.round(bar.y + bar.height)).toBe(760);
      // A compact header (≤ 56px) with the Settings gear as a link.
      const header = (await page.getByRole('banner').boundingBox())!;
      expect(header.height).toBeLessThanOrEqual(56);
      await expect(page.getByRole('banner').getByRole('link', { name: l.settings })).toBeVisible();
      expect(await scrollWidth(page)).toBeLessThanOrEqual(width);
    }

    await page.getByRole('banner').getByRole('link', { name: l.settings }).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.getByRole('banner').getByRole('link', { name: l.settings })).toHaveAttribute('aria-current', 'page');
    // No primary tab claims the current page on Settings.
    const nav = page.getByRole('navigation', { name: l.nav });
    await expect(nav.getByRole('link').and(page.locator('[aria-current]'))).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
}

test('desktop: brand, five sections, Settings and About in one header row', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await page.setViewportSize({ width: 1280, height: 800 });
  await seed(page);
  await page.goto('/muhurat');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link')).toHaveText([...LABELS.en.primary, 'Settings', 'About']);
  await expect(nav.getByRole('link', { name: 'Muhurat' })).toHaveAttribute('aria-current', 'page');
  const boxes = await boxesOf(nav.getByRole('link'));
  expect(new Set(boxes.map((b) => b.top)).size).toBe(1);
  const header = (await page.getByRole('banner').boundingBox())!;
  expect(header.height).toBeLessThanOrEqual(65);
  // The header gear is for narrow screens only, so there is exactly one Settings link.
  await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(1);

  await nav.getByRole('link', { name: 'About' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How Astro Guru calculates');
  await expect(nav.getByRole('link', { name: 'About' })).toHaveAttribute('aria-current', 'page');
  await expectNoAxeViolations(page);
});

test('the nav keeps one row on a short landscape phone @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await page.setViewportSize({ width: 740, height: 360 });
  await seed(page);
  await page.goto('/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const boxes = await boxesOf(nav.getByRole('link'));
  expect(boxes).toHaveLength(5);
  expect(new Set(boxes.map((b) => b.top)).size).toBe(1);
  // Below 30rem of height the bar stops being fixed, so it never covers content.
  expect(await nav.evaluate((el) => getComputedStyle(el).position)).not.toBe('fixed');
});

// WCAG 1.4.10: 400% zoom of a 1280px window is a 320×256 CSS px viewport. The
// nav stops being fixed there and wraps under the brand, edge to edge.
for (const language of ['en', 'hi'] as const) {
  test(`400% zoom: the nav row fits 320px with no horizontal scroll (${language})`, async ({ page, consoleErrors }) => {
    void consoleErrors;
    const l = LABELS[language];
    await seed(page, { language });
    for (const [width, height] of [
      [320, 256],
      [320, 480],
    ] as const) {
      await page.setViewportSize({ width, height });
      for (const path of ['/', '/companion']) {
        await page.goto(path);
        await page.locator('main h1').first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        const nav = page.getByRole('navigation', { name: l.nav });
        expect(await nav.evaluate((el) => getComputedStyle(el).position)).not.toBe('fixed');
        const links = nav.getByRole('link');
        await expect(links).toHaveText([...l.primary]);
        const boxes = await boxesOf(links);
        expect(new Set(boxes.map((b) => b.top)).size, `one row at ${width}×${height} on ${path}`).toBe(1);
        for (const b of boxes) {
          expect(b.left, `tab inside the viewport at ${width}×${height} on ${path}`).toBeGreaterThanOrEqual(0);
          expect(b.right, `tab inside the viewport at ${width}×${height} on ${path}`).toBeLessThanOrEqual(width);
          expect(b.labelClipped).toBe(false);
        }
        expect(await scrollWidth(page), `no horizontal scroll at ${width}×${height} on ${path}`).toBeLessThanOrEqual(width);
      }
    }
  });
}

test('list rows: observance days link to their day @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/calendar?month=2026-01');
  const rows = page.getByRole('region', { name: 'Observance days' }).getByRole('list').getByRole('link');
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(1)).toHaveAccessibleName(/Ekadashi.*Wednesday, 14 January 2026/);
  await rows.nth(1).click();
  await expect(page).toHaveURL(/\?date=2026-01-14$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Wednesday, 14 January 2026');
});

test('list rows: Settings links to About, Today links to the companion @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/settings');
  await page.getByRole('region', { name: 'About' }).getByRole('link', { name: 'How Astro Guru calculates' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('How Astro Guru calculates');

  await page.goto('/?date=2026-01-29');
  await expect(page.getByRole('link', { name: 'Ask the companion about this day' })).toHaveAttribute('href', '/companion?date=2026-01-29');
});

test('Kundli links to the companion with the profile chosen @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, {}, [ASHA]);
  await page.goto('/kundli');
  await expect(page.getByRole('link', { name: 'Ask the companion about this chart' })).toHaveAttribute('href', '/companion?profile=asha');
});

const REFLOW: Array<{ name: string; path: string; ready: string; profiles?: (typeof ASHA)[]; act?: (page: Page) => Promise<void> }> = [
  { name: 'Today', path: '/', ready: 'table' },
  { name: 'Calendar', path: '/calendar', ready: 'table.month' },
  {
    name: 'Muhurat results',
    path: '/muhurat',
    ready: 'form',
    act: async (page) => {
      await page.getByRole('button', { name: 'Find times' }).click();
      await page.locator('.muhurat-window').first().waitFor();
    },
  },
  { name: 'Kundli with a profile', path: '/kundli', ready: 'figure', profiles: [ASHA] },
  { name: 'Settings', path: '/settings', ready: '#data' },
];

for (const language of ['en', 'hi'] as const) {
  for (const r of REFLOW) {
    test(`reflow: ${r.name} has no horizontal scroll at 320px (${language}) @mobile`, async ({ page, consoleErrors }) => {
      void consoleErrors;
      await page.setViewportSize({ width: 320, height: 640 });
      await seed(page, { language }, r.profiles);
      await page.goto(r.path);
      await page.locator(r.ready).first().waitFor();
      if (language === 'en') await r.act?.(page);
      await page.evaluate(() => document.fonts.ready);
      expect(await scrollWidth(page)).toBeLessThanOrEqual(320);
    });
  }
}
