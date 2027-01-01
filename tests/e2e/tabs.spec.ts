import { ASHA, FIXED_NOW, STORAGE_KEY, expect, seed, test } from './fixtures';

// Two tabs of the web app share localStorage. Each must keep the other's
// changes, follow them live, and a deletion in one must not be undone by the
// other (audit ARCH-01).

const stored = (page: import('@playwright/test').Page) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null') as { profiles: { name: string }[]; preferences: { timeFormat: string } } | null, STORAGE_KEY);

test('two tabs keep each other’s changes, and a deletion in one clears the other', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, {}, [ASHA]);
  await page.goto('/settings'); // tab A, opened first
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');

  const tabB = await page.context().newPage();
  await tabB.clock.setFixedTime(FIXED_NOW);
  await tabB.goto('/kundli');
  await expect(tabB.getByRole('heading', { level: 2, name: 'Asha', exact: true })).toBeVisible();

  // Tab B adds a profile; tab A, which loaded before it, then changes a preference.
  await tabB.getByRole('button', { name: 'Add a profile' }).click();
  await tabB.getByLabel('Name').fill('Ravi');
  await tabB.getByLabel('Date of birth').fill('1988-03-02');
  await tabB.getByRole('radio', { name: 'Not known' }).check();
  await tabB.getByRole('combobox', { name: 'Search for a city' }).fill('Varanasi');
  await tabB.getByRole('option', { name: /Varanasi/ }).click();
  await tabB.getByRole('button', { name: 'Save profile' }).click();
  await expect(tabB.getByRole('heading', { level: 2, name: 'Ravi', exact: true })).toBeVisible();
  await expect.poll(async () => (await stored(page))?.profiles.map((p) => p.name)).toEqual(['Asha', 'Ravi']);

  await page.getByLabel('24-hour (19:15)').check();
  await expect.poll(async () => (await stored(page))?.preferences.timeFormat).toBe('24h');
  expect((await stored(page))?.profiles.map((p) => p.name)).toEqual(['Asha', 'Ravi']);

  // Tab B follows the change without a reload.
  await tabB.getByLabel('Chart for').selectOption('Asha');
  await expect(tabB.getByText('Born Wednesday, 15 August 1990 at 06:30, Varanasi, Uttar Pradesh')).toBeVisible();

  // Delete everything in tab A: tab B clears too and writes nothing back.
  await page.getByRole('button', { name: 'Delete all my data from this device' }).click();
  await page.getByRole('dialog', { name: 'Delete all data?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('status').last()).toHaveText('All data was deleted from this device.');
  await expect(tabB.getByRole('heading', { level: 2, name: 'Add a profile' })).toBeVisible();
  await tabB.waitForTimeout(500); // longer than the save delay
  expect(await stored(page)).toBeNull();

  // Tab B's next change is saved on its own: nothing deleted comes back with it.
  await addRavi(tabB, 'Meera');
  await expect.poll(async () => (await stored(page))?.profiles.map((p) => p.name)).toEqual(['Meera']);
  expect((await stored(page))?.preferences.timeFormat).not.toBe('24h');
});

async function addRavi(tab: import('@playwright/test').Page, name = 'Ravi') {
  await tab.getByLabel('Name').fill(name);
  await tab.getByLabel('Date of birth').fill('1988-03-02');
  await tab.getByRole('radio', { name: 'Not known' }).check();
  await tab.getByRole('combobox', { name: 'Search for a city' }).fill('Varanasi');
  await tab.getByRole('option', { name: /Varanasi/ }).click();
  await tab.getByRole('button', { name: 'Save profile' }).click();
  await expect(tab.getByRole('heading', { level: 2, name, exact: true })).toBeVisible();
}

test('a storage event that arrives after the tab merged and saved does not undo its change', async ({ page, consoleErrors }) => {
  void consoleErrors;
  await seed(page, {}, [ASHA]);
  await page.goto('/settings'); // tab A
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
  const tabB = await page.context().newPage();
  await tabB.clock.setFixedTime(FIXED_NOW);
  await tabB.goto('/kundli');
  await expect(tabB.getByRole('heading', { level: 2, name: 'Asha', exact: true })).toBeVisible();

  // Hold tab B's storage events, as a busy tab would receive them late.
  await tabB.evaluate(() => {
    const w = window as unknown as { held: Array<{ key: string | null; oldValue: string | null; newValue: string | null }> };
    w.held = [];
    window.addEventListener(
      'storage',
      (e) => {
        if (!e.isTrusted) return;
        e.stopImmediatePropagation();
        w.held.push({ key: e.key, oldValue: e.oldValue, newValue: e.newValue });
      },
      true,
    );
  });

  await page.getByLabel('24-hour (19:15)').check();
  await expect.poll(async () => (await stored(page))?.preferences.timeFormat).toBe('24h');

  // Tab B has not heard of it; its save reads the stored copy and merges.
  await tabB.getByRole('button', { name: 'Add a profile' }).click();
  await addRavi(tabB);
  await expect.poll(async () => (await stored(page))?.profiles.map((p) => p.name)).toEqual(['Asha', 'Ravi']);
  expect((await stored(page))?.preferences.timeFormat).toBe('24h');

  // Now the old event (Asha only) arrives. Tab B keeps Ravi, and so does the storage.
  const delivered = await tabB.evaluate(() => {
    const w = window as unknown as { held: Array<{ key: string | null; oldValue: string | null; newValue: string | null }> };
    for (const h of w.held) window.dispatchEvent(new StorageEvent('storage', { ...h, storageArea: localStorage }));
    return w.held.length;
  });
  expect(delivered).toBeGreaterThan(0);
  await tabB.waitForTimeout(500);
  await expect(tabB.getByLabel('Chart for')).toContainText('Ravi');
  expect((await stored(page))?.profiles.map((p) => p.name)).toEqual(['Asha', 'Ravi']);
});
