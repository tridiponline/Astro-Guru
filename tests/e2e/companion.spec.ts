import type { Page } from '@playwright/test';
import { API, done, mockCompanion, SIGNATURE, sse } from './companion-mock';
import { ASHA, expect, expectNoAxeViolations, seed, test } from './fixtures';

const conversation = (page: Page) => page.getByRole('region', { name: 'Conversation' });

test('asks a suggested question and shows the streamed reply @mobile', async ({ page, consoleErrors }) => {
  void consoleErrors;
  const sent = await mockCompanion(page, [{ body: sse(['text', { text: 'Today is Krishna Paksha ' }], ['text', { text: 'Dwadashi until 20:16.\n- It is a quiet day.' }], done()) }]);
  await seed(page);
  await page.goto('/companion');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Companion');
  await expect(page.getByRole('link', { name: 'Companion' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('About Thursday, 15 January 2026 at Varanasi, Uttar Pradesh')).toBeVisible();
  // No birth profiles, so no chart choice.
  await expect(page.getByLabel('Birth chart to include')).toHaveCount(0);

  await page.getByRole('button', { name: 'When is the next Ekadashi?' }).click();
  const c = conversation(page);
  await expect(c.getByText('Today is Krishna Paksha Dwadashi until 20:16.')).toBeVisible();
  await expect(c.getByText('Answered by claude-test')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'The companion replied.' })).toBeAttached();

  expect(sent).toHaveLength(1);
  expect(sent[0]).toEqual({
    locale: 'en',
    date: '2026-01-15',
    place: expect.objectContaining({ name: 'Varanasi', timeZone: 'Asia/Kolkata' }),
    settings: { lunarMonthSystem: 'purnimanta', riseSet: 'upper-limb-refracted' },
    chart: null,
    messages: [{ role: 'user', content: 'When is the next Ekadashi?' }],
  });
});

test('sends earlier answers back, and a shared chart without name or birth details', async ({ page, consoleErrors }) => {
  void consoleErrors;
  const sent = await mockCompanion(page, [{ body: sse(['text', { text: 'First answer.' }], done()) }, { body: sse(['text', { text: 'Second answer.' }], done()) }]);
  await seed(page, {}, [ASHA]);
  // The Kundli screen links here with the profile preselected.
  await page.goto('/kundli');
  await page.getByRole('link', { name: 'Ask the companion about this chart' }).click();
  await expect(page).toHaveURL(/\/companion\?profile=asha$/);
  const chartSelect = page.getByLabel('Birth chart to include');
  await expect(chartSelect).toHaveValue('asha');
  await expect(page.getByText(/but they can be worked out from the positions to within minutes/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'What does the current dasha period mean in tradition?' })).toBeVisible();

  const question = page.getByLabel('Your question');
  await question.fill('What is my Moon nakshatra?');
  await question.press('Enter');
  await expect(conversation(page).getByText('First answer.')).toBeVisible();
  await question.fill('And what does it mean?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(conversation(page).getByText('Second answer.')).toBeVisible();

  expect(sent[1]?.messages).toEqual([
    { role: 'user', content: 'What is my Moon nakshatra?' },
    // Earlier replies go back with the signature the server gave them.
    { role: 'assistant', content: 'First answer.', signature: SIGNATURE },
    { role: 'user', content: 'And what does it mean?' },
  ]);
  const chart = sent[1]!.chart!;
  expect(chart).toMatchObject({ timeKnown: true, housesFrom: 'ascendant', ascendant: { rashi: 'simha', nakshatra: 'magha', pada: 4 } });
  expect((chart.grahas as Array<{ graha: string; nakshatra: string }>).find((g) => g.graha === 'moon')?.nakshatra).toBe('rohini');
  expect((chart.dasha as { current: { mahadasha: { lord: string } } }).current.mahadasha.lord).toBe('jupiter');
  const chartJson = JSON.stringify(chart);
  for (const secret of ['Asha', '1990-08-15', '06:30', 'Varanasi', 'latitude', 'longitude', 'Asia/Kolkata', 'birth']) expect(chartJson).not.toContain(secret);

  // Choosing "None" stops sharing; a new conversation starts empty.
  await page.getByRole('button', { name: 'New conversation' }).click();
  await chartSelect.selectOption('');
  await page.getByRole('button', { name: 'How is the sunrise time calculated?' }).click();
  await expect(conversation(page).getByText('Second answer.')).toBeVisible();
  expect(sent[2]?.chart).toBeNull();
  expect(sent[2]?.messages).toHaveLength(1);
});

test('discards a refused reply and does not send it back', async ({ page, consoleErrors }) => {
  void consoleErrors;
  const sent = await mockCompanion(page, [
    { body: sse(['text', { text: 'PARTIAL TEXT' }], ['done', { stop: 'refusal', model: 'claude-test' }]) },
    { body: sse(['text', { text: 'Here is the Panchang.' }], done()) },
  ]);
  await seed(page);
  await page.goto('/companion');
  const question = page.getByLabel('Your question');
  await question.fill('Something the model declines');
  await question.press('Enter');
  await expect(conversation(page).getByText('The companion can’t help with that question.', { exact: false })).toBeVisible();
  await expect(page.getByText('PARTIAL TEXT')).toHaveCount(0);

  await question.fill('What is the tithi?');
  await question.press('Enter');
  await expect(conversation(page).getByText('Here is the Panchang.')).toBeVisible();
  expect(sent[1]?.messages).toEqual([{ role: 'user', content: 'What is the tithi?' }]);
});

test('stops a reply on request', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await mockCompanion(page, [{ body: sse(['text', { text: 'Too late' }], done()), delayMs: 10_000 }]);
  await seed(page);
  await page.goto('/companion');
  await page.getByRole('button', { name: 'Which times on this day are traditionally favourable?' }).click();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(conversation(page).getByText('Stopped before the reply finished.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeVisible();
});

test('explains limits, outages and unavailable servers', async ({ page }) => {
  // Failed responses are logged to the console by the browser, so this test does not assert a clean console.
  await mockCompanion(page, [
    { status: 429, headers: { 'Retry-After': '90' }, body: '{"error":"rate_limited"}' },
    { body: sse(['text', { text: 'Hal' }], ['error', { error: 'busy' }]) },
  ]);
  await seed(page);
  await page.goto('/companion');
  const question = page.getByLabel('Your question');
  await question.fill('One');
  await question.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'You’ve reached the companion’s limit for now. Please try again in 2 min.' })).toBeVisible();
  await question.fill('Two');
  await question.press('Enter');
  await expect(page.getByRole('alert').filter({ hasText: 'The companion is busy right now.' })).toBeVisible();

  await page.unrouteAll();
  await mockCompanion(page, [], { available: false, signInRequired: false, provider: null });
  await page.reload();
  await expect(page.getByText('The companion isn’t available on this server.')).toBeVisible();
  await expect(page.getByLabel('Your question')).toHaveCount(0);

  await page.unrouteAll();
  await page.route(API, (route) => route.abort('connectionrefused'));
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t reach the Astro Guru server.' })).toBeVisible();
  await page.unrouteAll();
  await mockCompanion(page, []);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByLabel('Your question')).toBeVisible();
});

test('asks for consent before the first question to an AI model, and remembers it', async ({ page, consoleErrors }) => {
  void consoleErrors;
  const sent = await mockCompanion(page, [{ body: sse(['text', { text: 'Fine.' }], done()) }]);
  await seed(page, { companionConsent: null });
  await page.goto('/companion');
  const notice = page.getByRole('region', { name: 'Before you ask' });
  await expect(notice).toContainText('sent to Anthropic through the Astro Guru server');
  await expect(notice).toContainText('Anthropic deletes them within 30 days');
  await expect(page.getByLabel('Your question')).toHaveCount(0);
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'The companion stays off until you agree.' })).toBeVisible();
  expect(sent).toHaveLength(0);

  await page.getByRole('button', { name: 'I understand, continue' }).click();
  await expect(page.getByLabel('Your question')).toBeVisible();
  await expect(page.getByText(/from there to Anthropic, the company that provides the AI model/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Your question')).toBeVisible();
});

test('asks again when the notice changes: consent to version 1 predates the birth-time disclosure', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await mockCompanion(page, [{ body: sse(['text', { text: 'Fine.' }], done()) }]);
  await seed(page, { companionConsent: 1 });
  await page.goto('/companion');
  const notice = page.getByRole('region', { name: 'Before you ask' });
  await expect(notice).toContainText('A chart holds no birth date or time, but both can be worked out from its positions to within minutes.');
  await expect(page.getByLabel('Your question')).toHaveCount(0);
  await page.getByRole('button', { name: 'I understand, continue' }).click();
  await expect(page.getByLabel('Your question')).toBeVisible();
});

test('reports a reply with a reason, sending only that exchange', async ({ page, consoleErrors }) => {
  void consoleErrors;
  const sent = await mockCompanion(page, [{ body: sse(['text', { text: 'An alarming reply.' }], done()) }]);
  await seed(page);
  await page.goto('/companion');
  await page.getByLabel('Your question').fill('Is today good?');
  await page.getByLabel('Your question').press('Enter');
  await expect(conversation(page).getByText('An alarming reply.')).toBeVisible();

  await conversation(page).getByRole('button', { name: 'Report reply' }).click();
  const form = page.getByRole('form', { name: 'Report this reply' });
  await expect(form).toContainText('kept for review for up to 90 days');
  await form.getByRole('radio', { name: 'It is frightening or alarming' }).check();
  await form.getByLabel('Anything else (optional)').fill('Too scary');
  // One primary (saffron) action per view (docs/DESIGN.md §1.6): with a draft
  // in the composer and the report form open, "Ask" is still the only one.
  await page.getByLabel('Your question').fill('And tomorrow?');
  await expect(page.locator('.button--primary')).toHaveCount(1);
  await expect(page.locator('.button--primary')).toHaveText('Ask');
  await expectNoAxeViolations(page);
  await form.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Thank you. The reply was reported.' })).toBeVisible();
  expect(sent.reports).toEqual([
    { reason: 'frightening', note: 'Too scary', question: 'Is today good?', reply: 'An alarming reply.', signature: SIGNATURE, model: 'claude-test', locale: 'en' },
  ]);
});

test('shows what the companion sees, and links from Today', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await mockCompanion(page, [{ body: sse(['text', { text: 'Fine.' }], done('offline')) }]);
  await seed(page);
  await page.goto('/?date=2026-01-29');
  await page.getByRole('link', { name: 'Ask the companion about this day' }).click();
  await expect(page).toHaveURL(/\/companion\?date=2026-01-29$/);
  await expect(page.getByText('About Thursday, 29 January 2026 at Varanasi, Uttar Pradesh')).toBeVisible();

  await page.getByText('What the companion sees').click();
  const data = page.getByRole('region', { name: 'What the companion sees' });
  await expect(data).toContainText('PANCHANG for Thursday, 29 January 2026 at Varanasi, Uttar Pradesh');
  await expect(data).toContainText('Ekadashi');
  await expect(data).not.toContainText('BIRTH CHART');

  await page.getByLabel('Your question').fill('Hi');
  await page.getByLabel('Your question').press('Enter');
  await expect(conversation(page).getByText('Answered by the offline demo (no AI model)')).toBeVisible();
});

for (const language of ['en', 'hi'] as const) {
  test(`axe: /companion with a conversation (${language}) @mobile`, async ({ page, consoleErrors }) => {
    void consoleErrors;
    await mockCompanion(page, [{ body: sse(['text', { text: 'Dwadashi.\n- A line.' }], done()) }]);
    await seed(page, { language, theme: language === 'hi' ? 'dark' : 'light' }, [ASHA]);
    await page.goto('/companion');
    await page.getByLabel(language === 'en' ? 'Your question' : 'आपका प्रश्न').fill('?');
    await page.getByLabel(language === 'en' ? 'Your question' : 'आपका प्रश्न').press('Enter');
    await expect(page.getByText('Dwadashi.')).toBeVisible();
    await page.locator('details summary').click();
    await expect(page.locator('.companion__context')).toBeVisible();
    await expectNoAxeViolations(page);
  });
}
