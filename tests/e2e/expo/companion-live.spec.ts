import { expect, seed, test } from '../fixtures';

/** The mobile Companion (react-native-web) against the real API with the offline provider. */
test('live: the mobile companion streams from the real API', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/companion?date=2026-01-29');
  await page.getByRole('button', { name: 'When is the next Ekadashi?' }).click();
  await expect(page.getByText(/Tithi: Shukla Paksha Ekadashi/)).toBeVisible();
  await expect(page.getByText('Answered by the offline demo (no AI model)')).toBeVisible();
});
