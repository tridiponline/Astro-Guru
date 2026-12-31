import { expect, expectNoAxeViolations, seed, test } from '../fixtures';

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

for (const r of [{ tab: /Today/ }, { tab: /Calendar/ }, { tab: /About/ }]) {
  test(`axe: ${r.tab.source} (dark)`, async ({ page }) => {
    await seed(page, { theme: 'dark' });
    await page.goto('/');
    await page.getByRole('tab', { name: r.tab }).or(page.getByRole('link', { name: r.tab })).first().click();
    await page.waitForLoadState('networkidle');
    await expectNoAxeViolations(page);
  });
}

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
