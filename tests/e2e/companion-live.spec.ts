import { ASHA, expect, seed, test } from './fixtures';

/**
 * The web Companion against the real API (apps/api with the offline provider,
 * started by playwright.config.ts): real CORS, real server-sent events and the
 * server's own grounding. The offline provider quotes lines of that grounding.
 */
test('live: the companion answers through the real API with server-computed data', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, {}, [ASHA]);
  await page.goto('/companion?profile=asha');
  const conversation = page.getByRole('region', { name: 'Conversation' });

  await page.getByRole('button', { name: 'When is the next Ekadashi?' }).click();
  await expect(conversation.getByText(/^Offline demo: no AI model is configured on this server\. From the app data:/)).toBeVisible();
  // Lines the server computed for 15 January 2026 in Varanasi, identical to the Today screen.
  const reply = conversation.locator('.companion__text').nth(1);
  await expect(reply).toContainText('Tithi: Krishna Paksha Dwadashi (tithi 27 of 30) from 17:53 (2026-01-14) until 20:16');
  await expect(reply).toContainText('Weekday (vara): Thursday');
  // The shared chart's current periods (computed on the device, sent as keys and months).
  await expect(reply).toContainText(/Current: Jupiter.* mahadasha September 2020 to September 2036; Mercury.* antardasha May 2025 to August 2027/);
  await expect(conversation.getByText('Answered by the offline demo (no AI model)')).toBeVisible();

  // A follow-up carries the history and still validates on the server.
  await page.getByLabel('Your question').fill('And tomorrow?');
  await page.getByLabel('Your question').press('Enter');
  await expect(conversation.getByText('Answered by the offline demo (no AI model)')).toHaveCount(2);
});
