import { API, done, mockCompanion, SIGNATURE, sse } from '../companion-mock';
import { ASHA, expect, expectNoAxeViolations, seed, test } from '../fixtures';

/** The mobile companion screen through react-native-web, against the mocked API. */
test('Companion: ask about a chart from Kundli', async ({ page, consoleErrors }) => {
  void consoleErrors;
  const sent = await mockCompanion(page, [
    { body: sse(['text', { text: 'In tradition, Jupiter periods ' }], ['text', { text: 'are linked with learning.' }], done()) },
    { body: sse(['text', { text: 'PARTIAL' }], ['done', { stop: 'refusal', model: 'claude-test' }]) },
  ]);
  await seed(page, { theme: 'dark' }, [ASHA]);
  await page.goto('/kundli');
  // A tab since task 16, and still reached from Today and Kundli.
  await expect(page.getByRole('tab', { name: /Companion/ }).or(page.getByRole('link', { name: /^Companion$/ })).first()).toBeVisible();
  await page.getByRole('link', { name: 'Ask the companion about this chart' }).click();
  await expect(page).toHaveURL(/\/companion\?profile=asha$/);
  await expect(page.getByText('About Thursday, 15 January 2026 at Varanasi, Uttar Pradesh')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Asha' })).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('button', { name: 'What does the current dasha period mean in tradition?' }).click();
  await expect(page.getByText('In tradition, Jupiter periods are linked with learning.')).toBeVisible();
  await expect(page.getByText('Answered by claude-test')).toBeVisible();
  const chart = sent[0]!.chart!;
  expect(chart).toMatchObject({ timeKnown: true, ascendant: { rashi: 'simha' } });
  for (const secret of ['Asha', '1990-08-15', '06:30', 'Varanasi', 'latitude']) expect(JSON.stringify(chart)).not.toContain(secret);

  // A refusal replaces any partial text with a respectful note.
  await page.getByLabel('Your question').fill('Something declined');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText(/^The companion can’t help with that question/)).toBeVisible();
  await expect(page.getByText('PARTIAL')).toHaveCount(0);

  await page.getByRole('button', { name: 'What the companion sees' }).click();
  await expect(page.getByText(/BIRTH CHART/)).toBeVisible();
  await expectNoAxeViolations(page);
});

test('Companion: ask about a day from Today', async ({ page, consoleErrors }) => {
  void consoleErrors;
  const sent = await mockCompanion(page, [{ body: sse(['text', { text: 'Ekadashi falls on 29 January.' }], done('offline')) }]);
  await seed(page);
  await page.goto('/?date=2026-01-20');
  await page.getByRole('link', { name: 'Ask the companion about this day' }).click();
  await expect(page).toHaveURL(/\/companion\?date=2026-01-20$/);
  await expect(page.getByText('About Tuesday, 20 January 2026 at Varanasi, Uttar Pradesh')).toBeVisible();
  await page.getByRole('button', { name: 'When is the next Ekadashi?' }).click();
  await expect(page.getByText('Ekadashi falls on 29 January.')).toBeVisible();
  await expect(page.getByText('Answered by the offline demo (no AI model)')).toBeVisible();
  expect(sent[0]).toMatchObject({ date: '2026-01-20', chart: null, messages: [{ role: 'user', content: 'When is the next Ekadashi?' }] });
  await expectNoAxeViolations(page);
});

test('Companion: consent before the first question, then report a reply', async ({ page, consoleErrors }) => {
  void consoleErrors;
  const sent = await mockCompanion(page, [{ body: sse(['text', { text: 'An alarming reply.' }], done()) }]);
  await seed(page, { companionConsent: null });
  await page.goto('/companion');
  await expect(page.getByText('Before you ask')).toBeVisible();
  await expect(page.getByText(/Anthropic deletes them within 30 days/)).toBeVisible();
  await expect(page.getByLabel('Your question')).toHaveCount(0);
  await page.getByRole('button', { name: 'I understand, continue' }).click();

  await page.getByLabel('Your question').fill('Is today good?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('An alarming reply.')).toBeVisible();
  await page.getByRole('button', { name: 'Report reply' }).click();
  await page.getByRole('radio', { name: 'It contradicts the calculated data' }).click();
  await expectNoAxeViolations(page);
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Thank you. The reply was reported.')).toBeVisible();
  expect(sent.reports).toEqual([
    { reason: 'inaccurate', note: '', question: 'Is today good?', reply: 'An alarming reply.', signature: SIGNATURE, model: 'claude-test', locale: 'en' },
  ]);
});

test('Companion: asking about another chart from Kundli selects that chart (MOBILE-03)', async ({ page, consoleErrors }) => {
  void consoleErrors;
  const sent = await mockCompanion(page, [{ body: sse(['text', { text: 'In tradition, this period is linked with learning.' }], done()) }]);
  await seed(page, {}, [ASHA, { ...ASHA, id: 'ravi', name: 'Ravi' }]);
  await page.goto('/kundli');
  await page.getByRole('radio', { name: 'Asha' }).click();
  await page.getByRole('link', { name: 'Ask the companion about this chart' }).click();
  await expect(page).toHaveURL(/\/companion\?profile=asha$/);
  // Kundli's "Chart for" choice is hidden with its tab, so this is the companion's chart choice.
  await expect(page.getByRole('radiogroup', { name: 'Chart for' })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: 'Asha' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'What does the current dasha period mean in tradition?' }).click();
  await expect(page.getByText('In tradition, this period is linked with learning.')).toBeVisible();

  // Back to Kundli (the Companion tab stays mounted), then ask about the other person.
  await page.goBack();
  await expect(page).toHaveURL(/\/kundli$/);
  await page.getByRole('radio', { name: 'Ravi' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Ravi' })).toBeVisible();
  await page.getByRole('link', { name: 'Ask the companion about this chart' }).click();
  await expect(page).toHaveURL(/\/companion\?profile=ravi$/);
  await expect(page.getByRole('radio', { name: 'Ravi' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('radio', { name: 'Asha' })).toHaveAttribute('aria-checked', 'false');
  // A new chart starts a new conversation: Asha's exchange is not shown or sent again.
  await expect(page.getByText('In tradition, this period is linked with learning.')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Try asking' })).toBeVisible();
  expect(sent).toHaveLength(1);
  await expectNoAxeViolations(page);
});

// No consoleErrors check: the dropped requests are logged by the browser on purpose.
test('Companion: offline notice; "Try again" says whether the connection is back', async ({ page }) => {
  await mockCompanion(page, [{ body: sse(['text', { text: 'Ekadashi falls on 29 January.' }], done()) }]);
  await seed(page);
  await page.goto('/companion');
  const suggestion = page.getByRole('button', { name: 'When is the next Ekadashi?' });
  await expect(suggestion).toBeVisible();
  // Suggestions are a list of questions: wrapped lines start at the left, not centred.
  expect(await suggestion.locator('[dir="auto"]').last().evaluate((el) => getComputedStyle(el).textAlign)).toMatch(/^(start|left)$/);

  // The connection drops (the newest route wins over the mock).
  const drop = (route: Parameters<Parameters<typeof page.route>[1]>[0]) => route.abort('internetdisconnected');
  await page.route(API, drop);
  await suggestion.click();
  await expect(page.getByText('You are offline. The companion needs an internet connection. Everything else in Astro Guru works without it.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeDisabled();

  // Still offline: the check is announced, and so is its result; the notice stays.
  const note = page.locator('[aria-live="polite"]', { hasText: /^You are offline\. The companion needs an internet connection\.$/ });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(note).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await expectNoAxeViolations(page);

  // Back online: the next check clears the notice and questions can be asked again.
  await page.unroute(API, drop);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/^You are offline/)).toHaveCount(0);
  await page.getByLabel('Your question').fill('When is the next Ekadashi?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('Ekadashi falls on 29 January.')).toBeVisible();
});
