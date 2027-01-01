import type { Locator } from '@playwright/test';
import { ASHA, STORAGE_KEY, expect, seed, test } from './fixtures';

// Expected values come from the engine (computeKundli) for a fictional birth:
// 15 August 1990, 06:30 IST, Varanasi. Ascendant Simha 10°21′59.17″, Moon in Rohini.
const row = (table: Locator, name: string) => table.getByRole('row').filter({ has: table.page().getByRole('rowheader', { name, exact: true }) });

test('creates a profile and shows its chart, positions and dasha @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/kundli');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kundli');
  await expect(page.getByRole('link', { name: 'Kundli' })).toHaveAttribute('aria-current', 'page');

  // No profile yet: the form is the first thing shown, and it validates.
  await expect(page.getByRole('heading', { level: 2, name: 'Add a profile' })).toBeVisible();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /^Enter a name, a date of birth/ })).toBeVisible();

  await page.getByLabel('Name').fill('Asha');
  await page.getByLabel('Date of birth').fill('1990-08-15');
  await page.getByRole('radio', { name: 'Exact (from a record)' }).check();
  await page.getByLabel('Time of birth').fill('06:30');
  await page.getByRole('combobox', { name: 'Search for a city' }).fill('Varanasi');
  await page.getByRole('option', { name: /Varanasi/ }).click();
  await page.getByRole('button', { name: 'Save profile' }).click();

  await expect(page.getByRole('heading', { level: 2, name: 'Asha', exact: true })).toBeVisible();
  await expect(page.getByText('Born Wednesday, 15 August 1990 at 6:30 am, Varanasi, Uttar Pradesh')).toBeVisible();
  await expect(page.getByText('The clock time was read as UTC+05:30, the offset in force there on that date.')).toBeVisible();
  // Engine: the ascendant crossed the navamsa boundary at Simha 10°00′ (D9 Mithuna → Karka) between 06:28 and 06:29.
  await expect(page.getByText(/^The navamsa \(D9\) ascendant changes sign within 5 minutes of this birth time\./)).toBeVisible();

  const d1 = page.getByRole('img', { name: 'Rashi chart (D1), North Indian style. The positions table lists the same placements.' });
  const d9 = page.getByRole('img', { name: /^Navamsa chart \(D9\), North Indian style/ });
  await expect(d1).toBeVisible();
  await expect(d9).toBeVisible();
  // North Indian: the top diamond is the 1st house, numbered by its sign (Simha = 5).
  await expect(d1.locator('.chart__cell--first')).toHaveAttribute('data-rashi', 'simha');
  await expect(d1.locator('.chart__cell--first .chart__labels')).toHaveText('Asc Me');
  await expect(d1.locator('[data-rashi="karka"] .chart__labels')).toHaveText('Su JuVe Ke(R)');
  await expect(d9.locator('.chart__cell--first')).toHaveAttribute('data-rashi', 'karka');

  const positions = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Nakshatra (pada)' }) });
  await expect(row(positions, 'Ascendant (Lagna)').getByRole('cell')).toHaveText(['Simha (Leo)', '10°21′59.17″', 'Magha (4)', '1', 'Karka (Cancer)', '—']);
  await expect(row(positions, 'Moon (Chandra)').getByRole('cell')).toHaveText(['Vrishabha (Taurus)', '16°33′10.63″', 'Rohini (2)', '10', 'Vrishabha (Taurus)', 'Direct']);
  await expect(row(positions, 'Saturn (Shani)').getByRole('cell').last()).toHaveText('Retrograde');

  const houses = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Lord' }) });
  await expect(row(houses, '12').getByRole('cell')).toHaveText(['Karka (Cancer)', 'Moon (Chandra)', 'Sun (Surya), Jupiter (Guru), Venus (Shukra), Ketu']);

  await expect(page.getByText('At birth the Moon was in Rohini; 5 y 1 m of the Moon (Chandra) period remained.')).toBeVisible();
  // The clock is fixed at 15 January 2026: Jupiter mahadasha, Mercury antardasha.
  const now = page.locator('details[open] > summary');
  await expect(now).toHaveCount(1);
  await expect(now).toHaveText('Jupiter (Guru) · Mon, 14 Sept, 2020 – Sun, 14 Sept, 2036Now');
  const antardashas = page.getByRole('table', { name: 'Antardashas within Jupiter (Guru)' });
  await expect(antardashas.locator('tr.is-now').getByRole('rowheader')).toHaveText('Mercury (Budh)Now');
  await expect(row(antardashas, 'Saturn (Shani)').getByRole('cell')).toHaveText(['Thu, 3 Nov, 2022', 'Fri, 16 May, 2025']);

  // Stored on this device only, and still there after a reload.
  // Saves are debounced, so poll for the write.
  const storedProfiles = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').profiles ?? [], STORAGE_KEY);
  await expect.poll(async () => (await storedProfiles()).map((p: { birth: unknown }) => p.birth)).toEqual([
    { date: '1990-08-15', time: '06:30', timeAccuracy: 'exact', place: expect.objectContaining({ name: 'Varanasi' }) },
  ]);
  await page.reload();
  await expect(page.getByRole('heading', { level: 2, name: 'Asha', exact: true })).toBeVisible();
});

test('South Indian style is remembered and keeps signs in fixed places', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, { timeFormat: '24h' }, [ASHA]);
  await page.goto('/kundli');
  await expect(page.getByText('Born Wednesday, 15 August 1990 at 06:30, Varanasi, Uttar Pradesh')).toBeVisible();
  await page.getByRole('radio', { name: 'South Indian' }).check();
  const d1 = page.getByRole('img', { name: /^Rashi chart \(D1\), South Indian style/ });
  // Pisces is the top-left cell; the ascendant's sign is marked and houses are numbered from it.
  const box = async (rashi: string) => (await d1.locator(`[data-rashi="${rashi}"] polygon`).boundingBox())!;
  const [meena, mesha, kumbha] = [await box('meena'), await box('mesha'), await box('kumbha')];
  expect(mesha.y).toBeCloseTo(meena.y, 0); // Aries is to the right of Pisces…
  expect(mesha.x).toBeGreaterThan(meena.x);
  expect(kumbha.x).toBeCloseTo(meena.x, 0); // …and Aquarius below it.
  expect(kumbha.y).toBeGreaterThan(meena.y);
  await expect(d1.locator('[data-rashi="meena"] .chart__number')).toHaveText('8');
  await expect(d1.locator('.chart__cell--first')).toHaveAttribute('data-rashi', 'simha');
  await page.reload();
  await expect(page.getByRole('radio', { name: 'South Indian' })).toBeChecked();
  await expect(page.getByRole('img', { name: /^Rashi chart \(D1\), South Indian style/ })).toBeVisible();
});

test('unknown birth time: Moon chart, no dasha, Moon shown as a range @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, {}, [ASHA]);
  await page.goto('/kundli');
  await page.getByRole('button', { name: 'Edit profile' }).click();
  await expect(page.getByLabel('Name')).toHaveValue('Asha');
  await expect(page.getByRole('combobox', { name: 'Search for a city' })).toHaveValue('Varanasi, Uttar Pradesh');
  await page.getByRole('radio', { name: 'Not known' }).check();
  await expect(page.getByLabel('Time of birth')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save profile' }).click();

  await expect(page.getByText('Born Wednesday, 15 August 1990 (time not known), Varanasi, Uttar Pradesh')).toBeVisible();
  await expect(page.getByText('Birth time not known: only time-independent results are shown.')).toBeVisible();
  await expect(page.getByRole('img')).toHaveCount(1);
  const chart = page.getByRole('img', { name: /^Moon chart \(Chandra lagna\), North Indian style/ });
  await expect(chart.locator('.chart__cell--first')).toHaveAttribute('data-rashi', 'vrishabha');
  await expect(page.getByText('Over that day it moved through Rohini → Mrigashira, in Vrishabha (Taurus).')).toBeVisible();
  const positions = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Nakshatra (pada)' }) });
  await expect(row(positions, 'Ascendant (Lagna)')).toHaveCount(0);
  await expect(row(positions, 'Moon (Chandra)').getByRole('cell')).toHaveText(['Vrishabha (Taurus)', '—', 'Rohini → Mrigashira', '—', '—', 'Direct']);
  await expect(page.getByRole('heading', { name: 'Houses · Moon chart (Chandra lagna)' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Vimshottari dasha' })).toHaveCount(0);
});

test('switches between profiles and deletes one after confirming', async ({ page, consoleErrors }) => {
  void consoleErrors;
  const ravi = { ...ASHA, id: 'ravi', name: 'Ravi', relation: 'family' as const, birth: { ...ASHA.birth!, date: '1985-02-01', time: '23:10' } };
  await seed(page, {}, [ASHA, ravi]);
  await page.goto('/kundli');
  await expect(page.getByRole('heading', { level: 2, name: 'Asha', exact: true })).toBeVisible();
  await page.getByLabel('Chart for').selectOption('Ravi');
  await expect(page.getByRole('heading', { level: 2, name: 'Ravi', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Delete profile' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Ravi and their birth details from this device?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Asha', exact: true })).toBeVisible();
  await expect(page.getByLabel('Chart for')).toHaveCount(0);
  await expect
    .poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').profiles.map((p: { name: string }) => p.name), STORAGE_KEY))
    .toEqual(['Asha']);
});
