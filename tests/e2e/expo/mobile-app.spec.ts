import type { Page } from '@playwright/test';
import { ASHA, expect, expectNoAxeViolations, seed, STORAGE_KEY, test, TROMSO } from '../fixtures';

const openTab = (page: Page, name: RegExp) => page.getByRole('tab', { name }).or(page.getByRole('link', { name })).first().click();

/**
 * The Expo app's screens rendered through react-native-web. This checks the
 * shared logic, navigation and accessibility semantics of the mobile code;
 * native-only behaviour (notifications, SQLite storage, Hermes Intl) still
 * needs a device run.
 */
test('onboarding, Today, Calendar and Settings', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await page.goto('/');
  await page.getByLabel('Search for a city').fill('Benares');
  await page.getByRole('button', { name: /Varanasi/ }).click();
  await expect(page.getByText('Thursday, 15 January 2026')).toBeVisible();
  await expect(page.getByText(/^Now:\s*Yamaganda/)).toBeVisible();
  await expect(page.getByText(/^6:45\s?am$/i)).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: /Next/ }).click();
  await expect(page).toHaveURL(/\?date=2026-01-16/);
  await expect(page.getByText('Friday, 16 January 2026')).toBeVisible();

  await page.getByRole('tab', { name: /Calendar/ }).or(page.getByRole('link', { name: /Calendar/ })).first().click();
  await expect(page.getByText('January 2026', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '15 12: Today, Thursday, 15 January 2026, Krishna Paksha Dwadashi' })).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: '14 11: Wednesday, 14 January 2026, Krishna Paksha Ekadashi' }).click();
  await expect(page).toHaveURL(/\?date=2026-01-14/);

  await page.getByRole('tab', { name: /Settings/ }).or(page.getByRole('link', { name: /Settings/ })).first().click();
  await page.getByRole('radio', { name: 'हिन्दी' }).click();
  await page.getByRole('radio', { name: 'गहरी' }).click();
  await expectNoAxeViolations(page);
  // Saved locally and restored on reload.
  await page.reload();
  await expect(page.getByRole('radio', { name: 'गहरी' })).toHaveAttribute('aria-checked', 'true');
});

test('"Use my location" keeps the nearest city and only a position rounded to about 1 km', async ({ page, context, consoleErrors }) => {
  void consoleErrors;
  // A fix about 2 km from the centre of Varanasi, to 11 m.
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 25.331_234, longitude: 83.021_987, accuracy: 20 });
  await page.goto('/');
  await page.getByRole('button', { name: /Use my location/ }).click();
  // Onboarding closes once a place is chosen, so the Today screen names it.
  await expect(page.getByText('Varanasi, Uttar Pradesh')).toBeVisible();
  const storedPlace = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? 'null')?.preferences?.place, STORAGE_KEY);
  await expect.poll(storedPlace).toMatchObject({ name: 'Varanasi', latitude: 25.33, longitude: 83.02, timeZone: 'Asia/Kolkata' });
  expect(JSON.stringify(await storedPlace())).not.toMatch(/25\.331|83\.021/);
});

for (const r of [{ tab: /Today/ }, { tab: /Calendar/ }]) {
  test(`axe: ${r.tab.source} (dark)`, async ({ page }) => {
    await seed(page, { theme: 'dark' });
    await page.goto('/');
    await openTab(page, r.tab);
    await page.waitForLoadState('networkidle');
    await expectNoAxeViolations(page);
  });
}

test('About opens from Settings (five tabs fit a phone)', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, { theme: 'dark' });
  await page.goto('/');
  await expect(page.getByRole('tab', { name: /About/ }).or(page.getByRole('link', { name: /^About$/ }))).toHaveCount(0);
  await openTab(page, /Settings/);
  await page.getByRole('link', { name: 'How Astro Guru calculates' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', { name: 'How Astro Guru calculates' })).toBeVisible();
  await expectNoAxeViolations(page);
});

test('Muhurat planner finds and explains windows', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/');
  await page.getByRole('tab', { name: /Muhurat/ }).or(page.getByRole('link', { name: /Muhurat/ })).first().click();
  await expect(page.getByText('Starting on: Thursday, 15 January 2026')).toBeVisible();
  await page.getByRole('radio', { name: '7 days' }).click();
  await page.getByRole('button', { name: /More filters/ }).click();
  await expect(page.getByRole('button', { name: /More filters/ })).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('checkbox', { name: 'Wednesday (Budhvar)' }).click();
  await expect(page.getByRole('checkbox', { name: 'Wednesday (Budhvar)' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Find times' }).click();
  // 13 windows over 15–21 January with the defaults (see tests/e2e/muhurat.spec.ts) minus Wednesday's 3.
  await expect(page.getByText('Times found: 10 (over 7 days)')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Thu, 15 Jan, 2026 · 12:07 pm – 1:27 pm' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /21 Jan/ })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

test('Kundli: add a profile, read the chart and dasha, switch style', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/');
  await openTab(page, /Kundli/);
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('alert')).toHaveText(/^Enter a name, a date of birth/);

  await page.getByLabel('Name', { exact: true }).fill('Asha');
  await page.getByLabel('Date of birth').fill('1990-08-15');
  await page.getByLabel('Time of birth').fill('06:30');
  await page.getByLabel('Search for a city').fill('Varanasi');
  await page.getByRole('button', { name: /Varanasi/ }).click();
  await page.getByRole('button', { name: 'Save profile' }).click();

  // Same expected values as the web Kundli test (engine output for this fictional birth).
  await expect(page.getByText('Born Wednesday, 15 August 1990 at 6:30 am, Varanasi, Uttar Pradesh')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Rashi chart (D1), North Indian style. The positions table lists the same placements.' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Navamsa chart \(D9\)/ })).toBeVisible();
  await expect(page.getByText('Simha (Leo) · 10°21′59.17″')).toBeVisible();
  await expect(page.getByText('Vrishabha (Taurus) · 16°33′10.63″')).toBeVisible();
  await expect(page.getByText('Rohini (2) · House 10 · Navamsa: Vrishabha (Taurus)')).toBeVisible();
  await expect(page.getByText('At birth the Moon was in Rohini; 5 y 1 m of the Moon (Chandra) period remained.')).toBeVisible();
  // The current mahadasha (clock fixed at 15 January 2026) starts open.
  const jupiter = page.getByRole('button', { name: /^Jupiter \(Guru\) · Mon, 14 Sept, 2020 – Sun, 14 Sept, 2036/ });
  await expect(jupiter).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('Fri, 16 May, 2025 – Sun, 22 Aug, 2027')).toBeVisible();
  await expectNoAxeViolations(page);

  await page.getByRole('radio', { name: 'South Indian' }).click();
  await expect(page.getByRole('img', { name: /^Rashi chart \(D1\), South Indian style/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'South Indian' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Born Wednesday, 15 August 1990 at 6:30 am, Varanasi, Uttar Pradesh')).toBeVisible();
});

test('Kundli: unknown birth time and deleting a profile (dark)', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, { theme: 'dark' }, [ASHA, { ...ASHA, id: 'ravi', name: 'Ravi', birth: { ...ASHA.birth!, time: null, timeAccuracy: 'unknown' } }]);
  await page.goto('/');
  await openTab(page, /Kundli/);
  await page.getByRole('radio', { name: 'Ravi' }).click();
  await expect(page.getByText('Born Wednesday, 15 August 1990 (time not known), Varanasi, Uttar Pradesh')).toBeVisible();
  await expect(page.getByRole('img', { name: /^Moon chart \(Chandra lagna\)/ })).toBeVisible();
  await expect(page.getByText('Rohini → Mrigashira', { exact: true })).toBeVisible();
  await expect(page.getByText('Vimshottari dasha')).toHaveCount(0);
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'Delete profile' }).click();
  await expect(page.getByText('Delete Ravi and their birth details from this device?')).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Born Wednesday, 15 August 1990 at 6:30 am, Varanasi, Uttar Pradesh')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Ravi' })).toHaveCount(0);
});

// Audit CALC-2: the mobile Today screen names each missing day boundary.
test('Today on a polar transition day explains what is missing', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, { place: TROMSO });
  await page.goto('/?date=2026-11-27');
  await expect(page.getByText('Friday, 27 November 2026')).toBeVisible();
  await expect(page.getByText(/^The Sun sets but does not rise again for more than a day \(the polar night begins\)/)).toBeVisible();
  await expect(page.getByText('Rahu Kaal', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Day', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Night', exact: true })).toHaveCount(0);
  await expectNoAxeViolations(page);
});
