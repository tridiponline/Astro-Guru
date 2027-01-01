import { readFile } from 'node:fs/promises';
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
