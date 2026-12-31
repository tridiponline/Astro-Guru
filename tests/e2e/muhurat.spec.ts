import { expect, seed, test } from './fixtures';

// Expected windows come from the engine for Varanasi, 15–21 January 2026, default criteria
// (avoid Rahu Kaal, Yamaganda, Gulika, Dur Muhurtam; favourable Choghadiya; 06:00–21:00; skip Rikta and Amavasya).
test('finds windows, explains them and ranks by score @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/muhurat');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Muhurat planner');
  await expect(page.getByRole('link', { name: 'Muhurat' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByLabel('Starting on')).toHaveValue('2026-01-15');

  await page.getByLabel('Search over').selectOption('7');
  await page.getByRole('button', { name: 'Find times' }).click();
  await expect(page.getByRole('status')).toHaveText('Times found: 13 (over 7 days)');

  const windows = page.locator('.muhurat-window');
  await expect(windows).toHaveCount(13);
  const first = windows.first();
  await expect(first.getByRole('heading', { level: 3 })).toHaveText('Thu, 15 Jan, 2026 · 12:07 pm – 1:27 pm');
  await expect(first.locator('.badge')).toHaveText('Score 2');
  await expect(first).toContainText('1 h 21 min · Tithi: Krishna Paksha Dwadashi · Nakshatra: Jyeshtha');
  const parts = first.getByRole('list', { name: 'Parts of this time' }).getByRole('listitem');
  await expect(parts).toHaveText([
    '12:07 pm – 12:28 pm · Labh Choghadiya (Favourable) · Abhijit Muhurta · Score 2',
    '12:28 pm – 1:27 pm · Labh Choghadiya (Favourable) · Score 1',
  ]);
  // Before the next sunrise, so it still belongs to Thursday's Hindu day.
  await expect(windows.nth(2).getByRole('heading', { level: 3 })).toHaveText('Thu, 15 Jan, 2026 · 6:00 am – 6:45 am (next day)');
  // Saturday 17th is Chaturdashi then Amavasya: skipped by the default Rikta/Amavasya rule.
  await expect(page.getByRole('heading', { level: 3, name: /17 Jan/ })).toHaveCount(0);

  await page.getByLabel('Order').selectOption('score');
  // Score first, then length, then earliest.
  const ranked = windows.locator('h3');
  await expect(ranked.nth(0)).toHaveText(/^Thu, 15 Jan, 2026 · 12:07 pm/);
  await expect(ranked.nth(1)).toHaveText(/^Tue, 20 Jan, 2026 · 10:47 am/);
  await expect(ranked.nth(2)).toHaveText(/^Thu, 15 Jan, 2026 · 4:08 pm/);

  await page.locator('summary', { hasText: 'How this is calculated' }).click();
  await expect(page.getByText('Abhijit Muhurta does not raise the score on Wednesdays, following tradition.')).toBeVisible();
});

test('filters change the result: any time of day and no tithi rule', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, { timeFormat: '24h' });
  await page.goto('/muhurat');
  await page.getByLabel('Search over').selectOption('7');
  await page.getByLabel('Any time', { exact: true }).check();
  await page.getByLabel(/^Skip Rikta tithis/).uncheck();
  await page.getByText('More filters').click();
  await page.getByLabel('Wednesday').check();
  await page.getByRole('button', { name: 'Find times' }).click();
  await expect(page.getByRole('status')).toHaveText(/^Times found: \d+ \(over 7 days\)$/);
  const headings = page.locator('.muhurat-window h3');
  await expect(headings.filter({ hasText: '17 Jan' }).first()).toBeVisible();
  await expect(headings.filter({ hasText: '21 Jan' })).toHaveCount(0);
  // Night-time windows appear once the clock window is removed.
  await expect(headings.filter({ hasText: /· (2[2-3]|0[0-5]):\d\d/ }).first()).toBeVisible();
});

test('shows a clear message when nothing matches', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/muhurat');
  await page.getByLabel('Search over').selectOption('7');
  await page.getByText('More filters').click();
  await page.getByLabel('Shortest time to show').selectOption('120');
  await page.getByLabel('From', { exact: true }).fill('12:00');
  await page.getByLabel('To', { exact: true }).fill('13:00');
  await page.getByRole('button', { name: 'Find times' }).click();
  await expect(page.getByText('No time matches all of these choices.', { exact: false })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Times found: 0 (over 7 days)');
});
