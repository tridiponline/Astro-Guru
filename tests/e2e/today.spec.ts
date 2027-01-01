import { expect, seed, test, STORAGE_KEY } from './fixtures';

test('first visit: choose a place by its former name, then see today @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Choose your place' })).toBeVisible();
  await page.getByRole('combobox').fill('Benares');
  await page.getByRole('option', { name: /Varanasi/ }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Thursday, 15 January 2026');
  await expect(page.getByText('Varanasi, Uttar Pradesh')).toBeVisible();

  // The choice is saved on the device and survives an immediate reload.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Thursday, 15 January 2026');
  expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).preferences.place.name, STORAGE_KEY)).toBe('Varanasi');
});

test('Today shows the Panchang, the current period and date navigation', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Thursday, 15 January 2026');
  await expect(main.getByText(/Krishna Paksha/).first()).toBeVisible();
  await expect(main.getByText('Dwadashi').first()).toBeVisible();
  // The current period is called out and highlighted.
  await expect(main.getByRole('region', { name: 'At a glance' }).getByText('Yamaganda', { exact: true })).toBeVisible();
  await expect(main.getByRole('row', { name: /Yamaganda/ }).getByText('Now', { exact: true })).toBeVisible();
  await expect(main.getByRole('definition').filter({ hasText: /^6:45\s?am$/i })).toBeVisible();

  await page.getByRole('button', { name: /Next/ }).click();
  await expect(page).toHaveURL(/\?date=2026-01-16$/);
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Friday, 16 January 2026');
  // Another day has no "now" markers.
  await expect(main.locator('.badge--now, tr.is-now')).toHaveCount(0);

  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page).toHaveURL(/\?date=2026-01-15$/);

  await page.getByText('How this is calculated').first().click();
  await expect(main.getByText(/Ayanamsa: Lahiri/)).toBeVisible();
});

for (const bad of ['2026-13-45', '2026-02-30', '1850-01-01', 'yesterday']) {
  test(`an invalid ?date (${bad}) falls back to today`, async ({ page, consoleErrors }) => {
    void consoleErrors;
    await seed(page);
    await page.goto(`/?date=${bad}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Thursday, 15 January 2026');
  });
}
