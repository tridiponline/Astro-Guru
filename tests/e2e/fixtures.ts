import { test as base, expect, type Page } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';

export const STORAGE_KEY = 'astro-guru:data';

/** 07:00 IST on Thursday 15 January 2026: after sunrise (06:45) in Varanasi, inside Yamaganda (06:45–08:05). */
export const FIXED_NOW = new Date('2026-01-15T01:30:00Z');

export const VARANASI = {
  name: 'Varanasi',
  region: 'Uttar Pradesh',
  countryCode: 'IN',
  latitude: 25.3167,
  longitude: 83.0104,
  timeZone: 'Asia/Kolkata',
  geonameId: 1253405,
};

/** New Delhi at the engine's reference coordinates (test/fixtures/reference-plan.ts), used for the near-boundary case. */
export const NEW_DELHI = {
  name: 'New Delhi',
  region: 'Delhi',
  countryCode: 'IN',
  latitude: 28.6139,
  longitude: 77.209,
  timeZone: 'Asia/Kolkata',
};

/** A place typed in by hand (not in the catalog): 69.65° N, with polar night and midnight sun. */
export const TROMSO = {
  name: 'Tromsø',
  region: 'Troms',
  countryCode: 'NO',
  latitude: 69.6492,
  longitude: 18.9553,
  timeZone: 'Europe/Oslo',
};

type SeedPlace = Omit<typeof VARANASI, 'geonameId'> & { geonameId?: number };

type Prefs = Partial<{
  language: 'en' | 'hi';
  theme: 'system' | 'light' | 'dark';
  timeFormat: '12h' | '24h';
  place: SeedPlace | null;
  chartStyle: 'north' | 'south';
  companionConsent: number | null;
}>;

type Birth = { date: string; time: string | null; timeAccuracy: 'exact' | 'approximate' | 'unknown'; place: typeof VARANASI };
export type SeedProfile = { id: string; name: string; relation: 'self' | 'family' | 'friend' | 'other'; birth: Birth | null; createdAt: string; updatedAt: string };

/** A fictional person used by the Kundli tests (expected values come from the engine). */
export const ASHA: SeedProfile = {
  id: 'asha',
  name: 'Asha',
  relation: 'self',
  birth: { date: '1990-08-15', time: '06:30', timeAccuracy: 'exact', place: VARANASI },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

/** A stored app document (schema version 1) as the web app would save it. */
export function appData(prefs: Prefs = {}, profiles: SeedProfile[] = []) {
  return {
    schemaVersion: 1,
    profiles,
    activeProfileId: profiles[0]?.id ?? null,
    preferences: {
      language: 'en',
      place: VARANASI,
      lunarMonthSystem: 'purnimanta',
      riseSet: 'upper-limb-refracted',
      nodeType: 'mean',
      timeFormat: '12h',
      theme: 'light',
      quietHours: { start: '22:00', end: '06:00' },
      chartStyle: 'north',
      // Accepted the AI companion's data notice; companion.spec.ts tests the notice itself.
      companionConsent: 2,
      ...prefs,
    },
    notificationRules: [],
  };
}

/** Seeds local storage once per test (not on every navigation, so reloads see saved changes). */
export async function seed(page: Page, prefs: Prefs = {}, profiles: SeedProfile[] = []) {
  await page.addInitScript(
    ([key, value]) => {
      if (!sessionStorage.getItem('e2e-seeded')) {
        localStorage.setItem(key, value);
        sessionStorage.setItem('e2e-seeded', '1');
      }
    },
    [STORAGE_KEY, JSON.stringify(appData(prefs, profiles))] as const,
  );
}

export async function expectNoAxeViolations(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

export const test = base.extend<{ consoleErrors: string[] }>({
  page: async ({ page }, use) => {
    await page.clock.setFixedTime(FIXED_NOW);
    await use(page);
  },
  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    await use(errors);
    expect(errors, 'browser console errors').toEqual([]);
  },
});
export { expect };
