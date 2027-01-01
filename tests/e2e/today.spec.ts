import { expect, expectNoAxeViolations, NEW_DELHI, seed, test, STORAGE_KEY, TROMSO } from './fixtures';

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

  // Both ayanas are labelled by convention (audit CALC-13); on 15 January both are Uttarayana.
  const ayanas = main.getByRole('term').filter({ hasText: /^Ayana \((tropical|sidereal)\)$/ });
  await expect(ayanas).toHaveText(['Ayana (tropical)', 'Ayana (sidereal)']);
  await expect(main.getByRole('term').filter({ hasText: 'Ritu (lunar)' })).toBeVisible();

  await page.getByText('How this is calculated').first().click();
  await expect(main.getByText(/Ayanamsa: Lahiri/)).toBeVisible();
  await expect(main.getByText(/the sidereal one turns at Makara Sankranti/)).toBeVisible();
});

for (const bad of ['2026-13-45', '2026-02-30', '1850-01-01', 'yesterday']) {
  test(`an invalid ?date (${bad}) falls back to today`, async ({ page, consoleErrors }) => {
    void consoleErrors;
    await seed(page);
    await page.goto(`/?date=${bad}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Thursday, 15 January 2026');
  });
}

// Audit CALC-2: on a polar transition day each missing day boundary is
// explained, and only the periods that need it are left out.
test('a polar transition day explains what is missing and keeps the periods that exist', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, { place: TROMSO });
  const main = page.getByRole('main');

  // Last sunrise before the polar night: daytime periods, no night.
  await page.goto('/?date=2026-11-27');
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('Friday, 27 November 2026');
  await expect(main.getByRole('note')).toHaveText(/^The Sun sets but does not rise again for more than a day \(the polar night begins\)/);
  await expect(main.getByRole('row', { name: /Rahu Kaal/ })).toBeVisible();
  await expect(main.getByRole('row', { name: /Nishita Muhurta/ })).toHaveCount(0);
  await expect(main.getByRole('table', { name: 'Day' })).toBeVisible();
  await expect(main.getByRole('table', { name: 'Night' })).toHaveCount(0);
  await expectNoAxeViolations(page);

  // The midnight sun begins: no sunset after the sunrise, so only the Brahma Muhurta before it.
  await page.goto('/?date=2026-05-18');
  await expect(main.getByRole('note')).toHaveText(/^The Sun rises but does not set again for more than a day \(the midnight sun begins\)/);
  await expect(main.getByRole('row', { name: /Brahma Muhurta/ })).toBeVisible();
  await expect(main.getByRole('row', { name: /Rahu Kaal/ })).toHaveCount(0);
});

// Audit CALC-8: a tithi boundary within the engine's measured error of the
// sunrise is noted as guidance. New Delhi 2026-06-30: Purnima ends 4.1 s after
// sunrise (packages/astrology-engine/test/helpers/pinned.ts).
test('a tithi change seconds from sunrise is noted, as guidance @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, { place: NEW_DELHI });
  const glance = page.getByRole('region', { name: 'At a glance' });
  await page.goto('/?date=2026-06-30');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Tuesday, 30 June 2026');
  await expect(glance.getByRole('note')).toHaveText(
    /^The tithi changes 4\.1 seconds from sunrise, within this app’s measured margin of error \(40 seconds\)\. Other almanacs may give a different tithi/,
  );
  await expectNoAxeViolations(page);
  // The next day has no such boundary.
  await page.goto('/?date=2026-07-01');
  await expect(page.getByRole('main').getByRole('heading', { level: 1 })).toHaveText('Wednesday, 1 July 2026');
  await expect(glance.getByRole('note')).toHaveCount(0);
});
