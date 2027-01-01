import { readFile } from 'node:fs/promises';
import { expect, seed, test, STORAGE_KEY } from './fixtures';

test('preferences apply across the app', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/settings');
  await page.getByLabel('24-hour (19:15)').check();
  await page.getByLabel('Dark').check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('link', { name: 'Today' }).click();
  // 24-hour times on the Today screen (sunrise in Varanasi is 06:45 IST).
  await expect(page.getByRole('main').getByRole('definition').filter({ hasText: /^06:45$/ })).toBeVisible();

  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Language').selectOption('hi');
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('सेटिंग्स');
  await expect(page.getByRole('navigation').first().getByRole('link', { name: 'आज' })).toBeVisible();
});

test('export, import and delete my data', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, { timeFormat: '24h' });
  await page.goto('/settings');

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download my data' }).click()]);
  const exported = JSON.parse(await readFile((await download.path())!, 'utf8'));
  expect(exported).toMatchObject({ app: 'astro-guru', data: { preferences: { timeFormat: '24h', place: { name: 'Varanasi' } } } });

  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import data from a file' }).click();
  await (await chooser).setFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"other"}') });
  await expect(page.getByRole('status').last()).toHaveText('Could not import this file: this is not an Astro Guru export');

  exported.data.preferences.timeFormat = '12h';
  const chooser2 = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import data from a file' }).click();
  await (await chooser2).setFiles({ name: 'good.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)) });
  await expect(page.getByRole('status').last()).toHaveText('Your data was imported.');
  await expect(page.getByLabel('12-hour (7:15 pm)')).toBeChecked();

  await page.getByRole('button', { name: 'Delete all my data from this device' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete all data?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).not.toBeNull();

  await page.getByRole('button', { name: 'Delete all my data from this device' }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('status').last()).toHaveText('All data was deleted from this device.');
  expect(await page.evaluate((k) => localStorage.getItem(k), STORAGE_KEY)).toBeNull();
});

test('"Use my location" keeps the nearest city and only a position rounded to about 1 km', async ({ page, context, consoleErrors }) => {
  void consoleErrors;
  // A fix about 2 km from the centre of Varanasi, to 11 m.
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 25.331_234, longitude: 83.021_987, accuracy: 20 });
  await seed(page);
  await page.goto('/settings');
  await page.getByRole('button', { name: /Use my location/ }).click();
  await expect(page.getByText(/nearest city Varanasi/)).toBeVisible();
  const storedPlace = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.preferences?.place, STORAGE_KEY);
  await expect.poll(storedPlace).toMatchObject({ name: 'Varanasi', latitude: 25.33, longitude: 83.02, timeZone: 'Asia/Kolkata' });
  expect(JSON.stringify(await storedPlace())).not.toMatch(/25\.331|83\.021/);
});
