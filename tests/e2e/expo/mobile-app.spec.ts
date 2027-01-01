import type { Page } from '@playwright/test';
import { ASHA, expect, expectNoAxeViolations, NEW_DELHI, seed, STORAGE_KEY, test, TROMSO } from '../fixtures';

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
  await expect(page.getByRole('region', { name: 'At a glance' }).getByText('Yamaganda', { exact: true })).toBeVisible();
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

test('About opens from Settings in the header', async ({ page, consoleErrors }) => {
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

test('Tab bar: five tabs, Settings in every header, Back returns to the tab it came from (MOBILE-02)', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, {}, [ASHA]);
  await page.goto('/');
  await expect(page.getByRole('tablist').last().getByRole('tab')).toHaveText([/Today/, /Calendar/, /Muhurat/, /Kundli/, /Companion/]);
  await expect(page.getByRole('tab', { name: /Today/ })).toHaveAttribute('aria-selected', 'true');
  for (const [tab, heading] of [
    [/Calendar/, 'January 2026'],
    [/Muhurat/, 'Muhurat planner'],
    [/Kundli/, 'Kundli'],
    [/Companion/, 'Companion'],
  ] as const) {
    await page.getByRole('tab', { name: tab }).click();
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
    // Only the focused tab's header is exposed, so there is exactly one Settings link.
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(1);
  }

  // Companion opened from Kundli: the Companion tab is highlighted and Back returns to Kundli.
  await page.getByRole('tab', { name: /Kundli/ }).click();
  await page.getByRole('link', { name: 'Ask the companion about this chart' }).click();
  await expect(page.getByRole('tab', { name: /Companion/ })).toHaveAttribute('aria-selected', 'true');
  await page.goBack();
  await expect(page).toHaveURL(/\/kundli$/);
  await expect(page.getByRole('tab', { name: /Kundli/ })).toHaveAttribute('aria-selected', 'true');

  // Settings is a stack screen over the tabs with its own Back button.
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('tab', { name: /Kundli/ })).toHaveCount(0);
  await expectNoAxeViolations(page);
  // Navigation targets are at least 44×44 (the web header's Back button defaults to 30×30).
  for (const target of [page.getByRole('link', { name: 'Back', exact: true })]) {
    const box = (await target.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/kundli$/);
  await expect(page.getByRole('tab', { name: /Kundli/ })).toHaveAttribute('aria-selected', 'true');
});

for (const [language, width] of [
  ['en', 412],
  ['hi', 412],
  // The narrowest phones: "Companion" (67px) is wider than an equal fifth of 320.
  ['en', 320],
  ['hi', 320],
] as const) {
  test(`Tab labels are not clipped (MOBILE-11, ${language}, ${width}px)`, async ({ page, consoleErrors }) => {
    void consoleErrors;
    await page.setViewportSize({ width, height: 800 });
    await seed(page, { language });
    await page.goto('/');
    const tabs = page.getByRole('tablist').last().getByRole('tab');
    await expect(tabs).toHaveCount(5);
    for (const tab of await tabs.all()) {
      const label = tab.locator('[dir="auto"]').last();
      const m = await label.evaluate((el) => {
        const s = getComputedStyle(el);
        const box = el.getBoundingClientRect();
        const bar = el.closest('[role="tablist"]')!.getBoundingClientRect();
        return {
          size: parseFloat(s.fontSize),
          line: parseFloat(s.lineHeight),
          family: s.fontFamily,
          height: box.height,
          inside: box.top >= bar.top && box.bottom <= bar.bottom + 0.5 && box.left >= bar.left - 0.5 && box.right <= bar.right + 0.5,
          truncated: el.scrollWidth > el.clientWidth + 1,
        };
      });
      // A full line box with room below the baseline (descenders, Devanagari marks), inside the bar.
      expect(m.line / m.size).toBeGreaterThanOrEqual(1.3);
      expect(m.height).toBeGreaterThanOrEqual(m.line - 0.5);
      expect(m.inside).toBe(true);
      expect(m.truncated).toBe(false);
      expect(m.family).toContain(language === 'hi' ? 'NotoSansDevanagari' : 'Inter');
    }
    await expectNoAxeViolations(page);
  });
}

test('List rows are links to the screens they name', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/calendar');
  // Observance rows: a link per Ekadashi, Purnima or Amavasya day, opening that day on Today.
  const observances = page.getByRole('link', { name: /Ekadashi/ });
  await expect(observances).toHaveCount(2);
  await observances.first().click();
  await expect(page).toHaveURL(/\/\?date=2026-01-14$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Wednesday, 14 January 2026' })).toBeVisible();

  // The method panel starts closed (its body is not rendered) and ends with a row to About; Back returns to Today.
  const method = page.getByRole('button', { name: /^How this is calculated/ });
  await expect(method).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('link', { name: 'How Astro Guru calculates' })).toHaveCount(0);
  await method.click();
  await expect(method).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('link', { name: 'How Astro Guru calculates' }).click();
  await expect(page).toHaveURL(/\/about$/);
  await expect(page.getByRole('heading', { level: 1, name: 'How Astro Guru calculates' })).toBeVisible();
  await expectNoAxeViolations(page);
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page).toHaveURL(/\/\?date=2026-01-14$/);

  await page.getByRole('link', { name: 'Ask the companion about this day' }).click();
  await expect(page).toHaveURL(/\/companion\?date=2026-01-14$/);
  await expect(page.getByRole('tab', { name: /Companion/ })).toHaveAttribute('aria-selected', 'true');
});

// Audit CALC-2: the mobile Today screen names each missing day boundary.
test('Today on a polar transition day explains what is missing', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, { place: TROMSO });
  await page.goto('/?date=2026-11-27');
  await expect(page.getByText('Friday, 27 November 2026')).toBeVisible();
  await expect(page.getByText(/^The Sun sets but does not rise again for more than a day \(the polar night begins\)/)).toBeVisible();
  // Rahu Kaal is listed twice: in the glance's key times and in the periods list.
  await expect(page.getByRole('region', { name: 'At a glance' }).getByText('Rahu Kaal', { exact: true })).toBeVisible();
  await expect(page.getByText('Rahu Kaal', { exact: true })).toHaveCount(2);
  // Only daytime Choghadiya exist, so the part is a heading instead of a Day/Night switch.
  await expect(page.getByRole('heading', { name: 'Day', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Night', exact: true })).toHaveCount(0);
  await expectNoAxeViolations(page);
});

// Audit CALC-8: New Delhi 2026-06-30, Purnima ends 4.1 s after sunrise.
test('Today notes a tithi change seconds from sunrise, as guidance', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, { place: NEW_DELHI });
  await page.goto('/?date=2026-06-30');
  await expect(page.getByText('Tuesday, 30 June 2026')).toBeVisible();
  await expect(page.getByText(/^The tithi changes 4\.1 seconds from sunrise, within this app’s measured margin of error \(40 seconds\)/)).toBeVisible();
  await expectNoAxeViolations(page);
  await page.goto('/?date=2026-07-01');
  await expect(page.getByText('Wednesday, 1 July 2026')).toBeVisible();
  await expect(page.getByText(/^The tithi changes/)).toHaveCount(0);
});

/** Visible elements that run past either edge of the screen, and text cut off with an ellipsis. */
async function offScreen(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.opacity === '0') continue;
      const text = (el.textContent ?? '').trim().slice(0, 40);
      if (r.right > width + 0.5 || r.left < -0.5) out.push(`${el.tagName} "${text}" [${Math.round(r.left)}, ${Math.round(r.right)}]`);
      if (s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.push(`cut off: "${text}"`);
    }
    return out;
  });
}

/** The lines a text element is drawn on (no-break spaces as spaces). */
async function textLines(el: ReturnType<Page['locator']>) {
  return el.evaluate((node) => {
    const rows: { top: number; text: string }[] = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      const text = t.textContent ?? '';
      for (let i = 0; i < text.length; i++) {
        const range = document.createRange();
        range.setStart(t, i);
        range.setEnd(t, i + 1);
        const rect = range.getClientRects()[0];
        if (!rect) continue;
        const row = rows.find((r) => Math.abs(r.top - rect.top) < 4) ?? rows[rows.push({ top: rect.top, text: '' }) - 1]!;
        row.text += text[i];
      }
    }
    return rows.sort((a, b) => a.top - b.top).map((r) => r.text.replace(/\u00A0/g, ' ').trim());
  });
}

for (const width of [320, 360]) {
  test(`Nothing runs past the screen edge at ${width}px (Today, Calendar, Muhurat results, Kundli, Settings)`, async ({ page, consoleErrors }) => {
    void consoleErrors;
    await page.setViewportSize({ width, height: 800 });
    await seed(page, {}, [ASHA]);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Thursday, 15 January 2026' })).toBeVisible();
    expect(await offScreen(page)).toEqual([]);
    await openTab(page, /Calendar/);
    await expect(page.getByRole('heading', { level: 1, name: 'January 2026' })).toBeVisible();
    expect(await offScreen(page)).toEqual([]);
    await openTab(page, /Muhurat/);
    await page.getByRole('button', { name: 'Find times' }).click();
    await expect(page.getByRole('heading', { name: /^Thu, 15 Jan, 2026 · / }).first()).toBeVisible();
    expect(await offScreen(page)).toEqual([]);
    await openTab(page, /Kundli/);
    await expect(page.getByRole('img', { name: /^Rashi chart \(D1\)/ })).toBeVisible();
    expect(await offScreen(page)).toEqual([]);
    // "Delete all my data from this device" used to run past the card and the screen at 320-375.
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    const del = page.getByRole('button', { name: 'Delete all my data from this device' });
    await del.scrollIntoViewIfNeeded();
    expect(await offScreen(page)).toEqual([]);
    expect(await textLines(del.locator('[dir="auto"]').last())).toHaveLength(2);
  });
}

test('Time ranges break only after the dash at 320px (Nishita, Muhurat windows)', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await page.setViewportSize({ width: 320, height: 800 });
  await seed(page);
  await page.goto('/');
  const nishita = page.getByLabel(/^Nishita Muhurta, Neutral, 11:40\spm – 12:33\sam\s\(next\sday\)$/);
  await nishita.scrollIntoViewIfNeeded();
  const lines = await textLines(nishita.getByText(/^11:40/));
  expect(lines.join(' ')).toBe('11:40 pm – 12:33 am (next day)');
  for (const line of lines.slice(0, -1)) expect(line).toMatch(/–$/);

  await openTab(page, /Muhurat/);
  await page.getByRole('button', { name: 'Find times' }).click();
  const heading = page.getByRole('heading', { name: /\(next day\)$/ }).first();
  await heading.scrollIntoViewIfNeeded();
  const time = await textLines(heading.locator('[dir="auto"]').last());
  expect(time.join(' ')).toMatch(/^\d{1,2}:\d\d [ap]m – \d{1,2}:\d\d [ap]m \(next day\)$/);
  for (const line of time.slice(0, -1)) expect(line).toMatch(/–$/);
});

test('Period rows are read with their traditional quality', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page);
  await page.goto('/');
  // On iOS and Android the row's label replaces its children, so it must carry the badge's words too.
  await expect(page.getByLabel(/^Yamaganda, Usually avoided, 6:45\sam – 8:05\sam, Now$/)).toBeVisible();
  await expect(page.getByLabel(/^Abhijit Muhurta, Favourable, 11:45\sam – 12:28\spm$/)).toBeVisible();
  await expect(page.getByLabel(/^Shubh, Favourable, 6:45\sam – 8:05\sam, Now$/)).toBeVisible();
});

test('Day or Night follows the date: the part holding now on today, Day on other dates', async ({ page, consoleErrors }) => {
  void consoleErrors;
  // 20:30 IST on 15 January, after sunset in Varanasi.
  await page.clock.setFixedTime(new Date('2026-01-15T15:00:00Z'));
  await seed(page);
  await page.goto('/');
  const part = (name: 'Day' | 'Night') => page.getByRole('tablist', { name: 'Choghadiya' }).getByRole('tab', { name });
  await expect(part('Night')).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: /Next/ }).click();
  await expect(page).toHaveURL(/\?date=2026-01-16/);
  await expect(part('Day')).toHaveAttribute('aria-selected', 'true');
  await expect(part('Night')).toHaveAttribute('aria-selected', 'false');
  await page.getByRole('button', { name: /Previous/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Thursday, 15 January 2026' })).toBeVisible();
  await expect(part('Night')).toHaveAttribute('aria-selected', 'true');
});

test('Tablets keep the phone tab bar: labels under the icons (768px)', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await page.setViewportSize({ width: 768, height: 1024 });
  await seed(page);
  await page.goto('/calendar');
  const tabs = page.getByRole('tablist').last().getByRole('tab');
  await expect(tabs).toHaveCount(5);
  for (const tab of await tabs.all()) {
    const gap = await tab.evaluate((el) => {
      const pill = Array.from(el.querySelectorAll('div')).find((d) => {
        const r = d.getBoundingClientRect();
        return Math.round(r.width) === 56 && Math.round(r.height) === 32;
      })!;
      const label = Array.from(el.querySelectorAll('[dir="auto"]')).at(-1)!;
      return label.getBoundingClientRect().top - pill.getBoundingClientRect().bottom;
    });
    expect(gap).toBeGreaterThanOrEqual(0);
  }
});

test('Calendar: today’s circle clears the paksha day below it (320px)', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await page.setViewportSize({ width: 320, height: 800 });
  await seed(page);
  await page.goto('/calendar');
  const today = page.locator('[aria-current="date"]');
  await expect(today).toHaveAccessibleName('15 12: Today, Thursday, 15 January 2026, Krishna Paksha Dwadashi');
  const m = await today.evaluate((el) => {
    const [day, paksha] = Array.from(el.querySelectorAll('[dir="auto"]'));
    const circle = day!.parentElement!.getBoundingClientRect();
    const digits = document.createRange();
    digits.selectNodeContents(paksha!);
    return { day: day!.textContent, paksha: paksha!.textContent?.trim(), width: circle.width, height: circle.height, gap: digits.getBoundingClientRect().top - circle.bottom };
  });
  expect(m).toMatchObject({ day: '15', paksha: '12' });
  expect(Math.round(m.width)).toBe(32);
  expect(Math.round(m.height)).toBe(32);
  expect(m.gap).toBeGreaterThanOrEqual(0);
});

test('Kundli chart labels in Hindi: 14px or more and lines that do not touch (320px)', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await page.setViewportSize({ width: 320, height: 800 });
  await seed(page, { language: 'hi' }, [ASHA]);
  await page.goto('/kundli');
  const chart = page.getByRole('img').first();
  await expect(chart).toBeVisible();
  const m = await chart.evaluate((el) => {
    const svg = el.querySelector('svg')!;
    const scale = svg.getBoundingClientRect().width / 400;
    // Labels are the texts with a line per row of grahas (tspans); house numbers are plain texts.
    const labels = Array.from(svg.querySelectorAll('text')).filter((t) => t.querySelector('tspan'));
    const size = Math.min(...labels.map((t) => parseFloat(getComputedStyle(t).fontSize)));
    const steps = labels.flatMap((t) => Array.from(t.querySelectorAll('tspan')).slice(1).map((s) => Number(s.getAttribute('dy'))));
    return { px: size * scale, size, minStep: Math.min(...steps) };
  });
  expect(m.px).toBeGreaterThanOrEqual(13.9);
  expect(m.minStep / m.size).toBeGreaterThanOrEqual(1.4);
});

test('About lists the open-source licences and credits GeoNames', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, {});
  await page.goto('/about');
  await expect(page.getByRole('heading', { name: 'Open-source software and data' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'GeoNames' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Creative Commons Attribution 4.0 licence' })).toBeVisible();
  await page.getByRole('link', { name: 'Open-source licences' }).click();
  await expect(page).toHaveURL(/\/licenses$/);
  await expect(page.getByRole('heading', { name: 'Open-source licences' })).toBeVisible();
  const engine = page.getByRole('button', { name: /^astronomy-engine/ });
  await expect(engine).toHaveAttribute('aria-expanded', 'false');
  await engine.click();
  await expect(page.getByText(/Copyright \(c\) 2019-2023 Don Cross/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^react-native 0\.88\.2 / })).toBeVisible();
  await expectNoAxeViolations(page);
});
