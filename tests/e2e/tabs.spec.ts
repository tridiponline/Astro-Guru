import { ASHA, FIXED_NOW, STORAGE_KEY, expect, seed, test } from './fixtures';

// Two tabs of the web app share localStorage. Each must keep the other's
// changes, follow them live, and a deletion in one must not be undone by the
// other (audit ARCH-01).

const stored = (page: import('@playwright/test').Page) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as { profiles: { name: string }[]; preferences: { timeFormat: string } } | null, STORAGE_KEY);

test('two tabs keep each other’s changes, and a deletion in one clears the other', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, {}, [ASHA]);
  await page.goto('/settings'); // tab A, opened first
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');

  const tabB = await page.context().newPage();
  await tabB.clock.setFixedTime(FIXED_NOW);
  await tabB.goto('/kundli');
  await expect(tabB.getByRole('heading', { level: 2, name: 'Asha', exact: true })).toBeVisible();

  // Tab B adds a profile; tab A, which loaded before it, then changes a preference.
  await tabB.getByRole('button', { name: 'Add a profile' }).click();
  await tabB.getByLabel('Name').fill('Ravi');
  await tabB.getByLabel('Date of birth').fill('1988-03-02');
  await tabB.getByRole('radio', { name: 'Not known' }).check();
  await tabB.getByRole('combobox', { name: 'Search for a city' }).fill('Varanasi');
  await tabB.getByRole('option', { name: /Varanasi/ }).click();
  await tabB.getByRole('button', { name: 'Save profile' }).click();
  await expect(tabB.getByRole('heading', { level: 2, name: 'Ravi', exact: true })).toBeVisible();
  await expect.poll(async () => (await stored(page))?.profiles.map((p) => p.name)).toEqual(['Asha', 'Ravi']);

  await page.getByLabel('24-hour (19:15)').check();
  await expect.poll(async () => (await stored(page))?.preferences.timeFormat).toBe('24h');
  expect((await stored(page))?.profiles.map((p) => p.name)).toEqual(['Asha', 'Ravi']);

  // Tab B follows the change without a reload.
  await tabB.getByLabel('Chart for').selectOption('Asha');
  await expect(tabB.getByText('Born Wednesday, 15 August 1990 at 06:30, Varanasi, Uttar Pradesh')).toBeVisible();

  // Delete everything in tab A: tab B clears too and writes nothing back.
  await page.getByRole('button', { name: 'Delete all my data from this device' }).click();
  await page.getByRole('dialog', { name: 'Delete all data?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('status').last()).toHaveText('All data was deleted from this device.');
  await expect(tabB.getByRole('heading', { level: 2, name: 'Add a profile' })).toBeVisible();
  await tabB.waitForTimeout(500); // longer than the save delay
  expect(await stored(page)).toBeNull();
});
