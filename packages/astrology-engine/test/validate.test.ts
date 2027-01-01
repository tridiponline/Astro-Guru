import { describe, expect, it } from 'vitest';
import { computeKundli } from '../src/kundli/kundli';
import { findMuhurat } from '../src/muhurat/planner';
import { computeDaySummary, computeMonthSummaries } from '../src/panchang/daySummary';
import { computePanchang } from '../src/panchang/panchang';
import { assertValidPlaceAndDate } from '../src/validate';

/**
 * One input check for every engine entry point that takes a place and a date
 * (audit CALC-11). Before it, computePanchang computed longitude 400 as 40° E,
 * let latitude 95 or NaN reach astronomy-engine (which throws a plain string,
 * not an Error), and accepted the abbreviation "EST", while computeKundli
 * range-checked coordinates on its own.
 */
const DELHI = { latitude: 28.6139, longitude: 77.209 };
const good = { date: '2026-01-15', location: DELHI, timeZone: 'Asia/Kolkata' };

const entryPoints: Array<[string, (input: typeof good) => unknown]> = [
  ['computePanchang', (i) => computePanchang(i)],
  ['computeKundli', (i) => computeKundli({ ...i, time: '06:30' })],
  ['computeDaySummary', (i) => computeDaySummary(i.date, i.location, i.timeZone)],
  ['findMuhurat', (i) => findMuhurat({ startDate: i.date, days: 1, location: i.location, timeZone: i.timeZone })],
];

type Patch = Partial<Omit<typeof good, 'location'>> & { location?: Record<string, unknown> };
const bad: Array<[string, Patch, RegExp]> = [
  ['latitude above 90', { location: { latitude: 95, longitude: 77 } }, /^latitude must be a finite number of degrees from -90 to 90, got 95$/],
  ['latitude below -90', { location: { latitude: -90.5, longitude: 77 } }, /latitude .* got -90\.5$/],
  ['latitude NaN', { location: { latitude: Number.NaN, longitude: 77 } }, /latitude .* got NaN$/],
  ['latitude infinite', { location: { latitude: Number.POSITIVE_INFINITY, longitude: 77 } }, /latitude .* got Infinity$/],
  ['latitude missing', { location: { longitude: 77 } }, /latitude .* got undefined$/],
  ['longitude 400 (was computed as 40° E)', { location: { latitude: 28, longitude: 400 } }, /^longitude must be a finite number of degrees from -180 to 180, got 400$/],
  ['longitude below -180', { location: { latitude: 28, longitude: -180.01 } }, /longitude .* got -180\.01$/],
  ['longitude NaN', { location: { latitude: 28, longitude: Number.NaN } }, /longitude .* got NaN$/],
  ['longitude as a string', { location: { latitude: 28, longitude: '77' } }, /longitude .* got 77$/],
  ['elevation NaN', { location: { latitude: 28, longitude: 77, elevation: Number.NaN } }, /^elevation must be a finite number of metres/],
  ['date not YYYY-MM-DD', { date: '2026-1-15' }, /Expected a date as YYYY-MM-DD/],
  ['date that does not exist', { date: '2026-02-30' }, /Invalid calendar date: 2026-02-30/],
  ['unknown zone', { timeZone: 'Mars/Olympus' }, /Unknown IANA time zone: Mars\/Olympus/],
  ['abbreviation EST (a fixed offset)', { timeZone: 'EST' }, /Ambiguous time zone "EST"/],
  ['abbreviation IST (India, Israel or Ireland)', { timeZone: 'IST' }, /time zone/],
  // Computed before, as the next date's sunrise under this date's weekday.
  ['a date the clock skipped (Apia 2011-12-30)', { date: '2011-12-30', timeZone: 'Pacific/Apia' }, /^2011-12-30 did not happen in Pacific\/Apia: the clock skipped that date$/],
  ['a date the clock skipped (Kiritimati 1994-12-31)', { date: '1994-12-31', timeZone: 'Pacific/Kiritimati' }, /did not happen in Pacific\/Kiritimati/],
];

describe('shared input validation', () => {
  for (const [name, call] of entryPoints) {
    it.each(bad)(`${name} rejects %s with a RangeError`, (_label, patch, message) => {
      const input = { ...good, ...patch, location: (patch.location ?? good.location) as typeof DELHI };
      expect(() => call(input)).toThrow(RangeError);
      expect(() => call(input)).toThrow(message);
    });
  }

  it('accepts the full coordinate range, elevation and IANA names including UTC and Etc/…', () => {
    for (const location of [
      { latitude: 90, longitude: 180 },
      { latitude: -90, longitude: -180 },
      { latitude: 0, longitude: 0, elevation: 4500 },
    ]) {
      expect(() => assertValidPlaceAndDate({ ...good, location })).not.toThrow();
    }
    for (const timeZone of ['UTC', 'Etc/GMT-14', 'America/Argentina/Buenos_Aires', 'Asia/Kathmandu']) {
      expect(() => assertValidPlaceAndDate({ ...good, timeZone })).not.toThrow();
    }
  });

  it('valid input still computes (Apia, next to the date line)', () => {
    const p = computePanchang({ date: '2026-01-15', location: { latitude: -13.8333, longitude: -171.7667 }, timeZone: 'Pacific/Apia' });
    expect(p.sun.sunrise).toMatch(/^2026-01-15T06:\d\d:\d\d\+13:00$/);
  });

  it('leaves a date the clock skipped out of month summaries and Muhurat searches, and computes its neighbours (Apia, December 2011)', () => {
    const apia = { latitude: -13.8333, longitude: -171.7667 };
    const days = computeMonthSummaries(2011, 12, apia, 'Pacific/Apia');
    expect(days).toHaveLength(30);
    expect(days.map((d) => d.date)).not.toContain('2011-12-30');
    expect(days.find((d) => d.date === '2011-12-29')!.vara).toBe('thursday');
    expect(days.find((d) => d.date === '2011-12-31')!.vara).toBe('saturday');
    // The day before ends at the first sunrise of the day after (the clock went from 29 Dec 23:59:59 to 31 Dec 00:00).
    expect(computePanchang({ date: '2011-12-29', location: apia, timeZone: 'Pacific/Apia' }).sun.nextSunrise).toBe(
      computePanchang({ date: '2011-12-31', location: apia, timeZone: 'Pacific/Apia' }).sun.sunrise,
    );

    const r = findMuhurat({ startDate: '2011-12-29', days: 3, location: apia, timeZone: 'Pacific/Apia' });
    expect(r.skippedDays).toEqual([{ date: '2011-12-30', reason: 'date-not-in-zone' }]);
    const dates = new Set(r.windows.map((w) => w.date));
    expect(dates.has('2011-12-29') && dates.has('2011-12-31')).toBe(true);
  });
});
