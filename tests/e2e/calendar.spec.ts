import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, seed, test } from './fixtures';

test('month grid marks observance days and links to the day @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/calendar');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('January 2026');
  await expect(page.getByText('Pausha – Magha (Purnimanta)')).toBeVisible();
  // Paush Purnima 3rd, Shattila Ekadashi 14th, Mauni Amavasya 18th, Jaya Ekadashi 29th (udaya tithi, Varanasi).
  const marked = page.locator('a.month__cell').filter({ has: page.locator('.month__marker') });
  await expect(marked.locator('.month__day')).toHaveText(['3', '14', '18', '29']);
  await expect(page.locator('[aria-current="date"]')).toHaveAccessibleName(/^Thursday, 15 January 2026: Krishna Paksha Dwadashi$/);
  await expect(page.locator('table.month a[href="/?date=2026-01-14"]')).toHaveAccessibleName('Wednesday, 14 January 2026: Krishna Paksha Ekadashi');

  await page.locator('table.month').getByRole('link', { name: /14 January 2026/ }).click();
  await expect(page).toHaveURL(/\?date=2026-01-14$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Wednesday, 14 January 2026');
});

test('month navigation and on-device ICS export', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/calendar?month=2026-01');
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(page).toHaveURL(/month=2026-02/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('February 2026');
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('January 2026');

  await page.getByLabel('Rahu Kaal').check();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download calendar file' }).click()]);
  expect(download.suggestedFilename()).toBe('astro-guru-varanasi-2026-01-01.ics');
  const ics = await readFile((await download.path())!, 'utf8');
  // 4 observance days + one Rahu Kaal per day for 31 days.
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(35);
  expect(ics).toContain('SUMMARY:Ekadashi (Krishna Paksha)');
  await expect(page.getByRole('status')).toHaveText('Calendar file created with 35 events.');
});

/**
 * Visible cell content that leaves its day cell, or a cell cut off by the card
 * edge (MOBILE-09). Measured without the emergency word break
 * (overflow-wrap: anywhere), so a tithi name split mid-word also counts.
 */
const cellOverflow = (page: Page) =>
  page.evaluate(() => {
    // The same as a `.month * { overflow-wrap: normal !important }` rule, set
    // through the CSSOM: the Content-Security-Policy (style-src 'self') blocks
    // an injected <style> element, but not inline styles set from script.
    const inMonth = [...document.querySelectorAll<HTMLElement>('.month *')];
    const saved = inMonth.map((el) => [el.style.getPropertyValue('overflow-wrap'), el.style.getPropertyPriority('overflow-wrap')] as const);
    for (const el of inMonth) el.style.setProperty('overflow-wrap', 'normal', 'important');
    const card = document.querySelector('.month-card')!.getBoundingClientRect();
    const out: string[] = [];
    for (const cell of document.querySelectorAll('a.month__cell')) {
      const c = cell.getBoundingClientRect();
      const date = cell.getAttribute('href');
      if (c.right > card.right + 0.5) out.push(`${date}: cell cut off by the card`);
      for (const el of cell.querySelectorAll<HTMLElement>('.month__day, .month__paksha-day, .month__tithi, .month__marker')) {
        const style = getComputedStyle(el);
        // Visually hidden (clip) or not shown at this width.
        if (style.position === 'absolute' || style.display === 'none') continue;
        const r = el.getBoundingClientRect();
        if (r.left < c.left - 0.5 || r.right > c.right + 0.5 || el.scrollWidth > el.clientWidth + 1) {
          out.push(`${date}: ${el.className} "${el.textContent}" ${Math.round(r.left)}–${Math.round(r.right)} in a cell at ${Math.round(c.left)}–${Math.round(c.right)}`);
        }
      }
    }
    inMonth.forEach((el, i) => {
      const [value, priority] = saved[i]!;
      if (value) el.style.setProperty('overflow-wrap', value, priority);
      else el.style.removeProperty('overflow-wrap');
    });
    return out;
  });

for (const language of ['en', 'hi'] as const) {
  test(`day cells hold their content from phone to desktop widths (${language})`, async ({ page, consoleErrors }) => {
    void consoleErrors;
    await seed(page, { language });
    // January 2026 has the widest marker ("Amavasya"); February 2027 the widest tithi word ("Chaturdashi,").
    for (const month of ['2026-01', '2027-02']) {
      await page.goto(`/calendar?month=${month}`);
      await page.locator('table.month').waitFor();
      await page.evaluate(() => document.fonts.ready);
      // 641–900px are the tablet widths where the full cells used to spill into the next day.
      for (const width of [320, 412, 641, 700, 768, 834, 900, 1024, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        expect(await cellOverflow(page), `${month} at ${width}px`).toEqual([]);
      }
    }
  });
}
