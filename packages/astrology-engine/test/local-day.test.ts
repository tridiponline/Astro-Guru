import * as fc from 'fast-check';
import { Settings } from 'luxon';
import { afterEach, describe, expect, it } from 'vitest';
import { hinduDayBounds } from '../src/panchang/dayBoundaries';
import { addDays, endOfLocalDay, localDateOf, nextLocalMidnight, offsetMinutes, startOfLocalDay } from '../src/time';

/**
 * The first instant of a local date (audit TEST-5). Luxon resolves a clock
 * time that occurs twice using an offset guessed from the current time, so
 * every check below runs with the clock set to a northern summer and a
 * northern winter date.
 */
const NOWS = [Date.UTC(2026, 6, 1), Date.UTC(2027, 0, 1)];
const realNow = Settings.now;
afterEach(() => {
  Settings.now = realNow;
});
function atEachNow(check: () => void) {
  for (const now of NOWS) {
    Settings.now = () => now;
    check();
  }
}

const HAVANA = { latitude: 23.1136, longitude: -82.3666 };

describe('first instant of a local date', () => {
  it('starts a day at the first of two midnights where the clock goes back across midnight (Havana 2026-11-01, 01:00 → 00:00)', () => {
    atEachNow(() => {
      // 00:00 -04:00 (CDT), before the clock goes back; 00:00 -05:00 comes an hour later.
      const first = Date.UTC(2026, 10, 1, 4);
      expect(startOfLocalDay('2026-11-01', 'America/Havana')).toBe(first);
      expect(endOfLocalDay('2026-10-31', 'America/Havana')).toBe(first);
      expect(nextLocalMidnight(startOfLocalDay('2026-10-31', 'America/Havana'), 'America/Havana')).toBe(first);
      expect(offsetMinutes(first, 'America/Havana')).toBe(-240);
    });
  });

  it('makes consecutive Panchang days meet on that date', () => {
    atEachNow(() => {
      const before = hinduDayBounds('2026-10-31', 'America/Havana', HAVANA);
      const after = hinduDayBounds('2026-11-01', 'America/Havana', HAVANA);
      expect(after.start).toBe(before.end);
      expect(before.nextSunrise).toBe(after.sunrise);
    });
  });

  it('starts a day at the clock change where the clock skips midnight (Santiago 2026-09-06, 24:00 → 01:00)', () => {
    atEachNow(() => {
      const change = Date.UTC(2026, 8, 6, 4);
      expect(startOfLocalDay('2026-09-06', 'America/Santiago')).toBe(change);
      expect(endOfLocalDay('2026-09-05', 'America/Santiago')).toBe(change);
      expect(localDateOf(change - 1, 'America/Santiago')).toBe('2026-09-05');
      expect(localDateOf(change, 'America/Santiago')).toBe('2026-09-06');
    });
  });

  it('gives an ordinary midnight everywhere else (New Delhi, Kathmandu, Chatham)', () => {
    expect(startOfLocalDay('2026-03-15', 'Asia/Kolkata')).toBe(Date.UTC(2026, 2, 14, 18, 30));
    expect(startOfLocalDay('2026-03-15', 'Asia/Kathmandu')).toBe(Date.UTC(2026, 2, 14, 18, 15));
    expect(startOfLocalDay('2026-03-15', 'Pacific/Chatham')).toBe(Date.UTC(2026, 2, 14, 10, 15));
  });

  const ZONES = [
    'America/Havana', // back across midnight
    'America/Santiago', // forward at midnight
    'America/Asuncion',
    'Asia/Beirut', // at midnight both ways
    'Australia/Lord_Howe', // 30 minutes
    'Antarctica/Troll', // 2 hours
    'Pacific/Apia', // skipped 2011-12-30
    'Pacific/Kiritimati', // skipped 1994-12-31
    'Asia/Kolkata',
    'Europe/London',
    'America/New_York',
  ];

  /** The date and its next date chain without a gap or overlap, and nothing before the start has the date. */
  function checkDay(date: string, zone: string) {
    const start = startOfLocalDay(date, zone);
    const end = endOfLocalDay(date, zone);
    expect(end, `${zone} ${date}`).toBe(startOfLocalDay(addDays(date, 1), zone));
    expect(end).toBeGreaterThanOrEqual(start);
    expect(localDateOf(start - 1, zone) < date, `${zone} ${date}: the instant before the start`).toBe(true);
    if (end > start) {
      // A date that exists starts on itself, and nextLocalMidnight finds its end.
      expect(localDateOf(start, zone), `${zone} ${date}`).toBe(date);
      expect(nextLocalMidnight(start, zone), `${zone} ${date}`).toBe(end);
    } else {
      // A skipped date has no length; nextLocalMidnight gives the end of the next date that exists.
      expect(nextLocalMidnight(start, zone), `${zone} ${date}`).toBe(endOfLocalDay(addDays(date, 1), zone));
    }
  }

  it('chains days around every change of UTC offset, 1990-2035, in zones with unusual clock changes', () => {
    let checked = 0;
    for (const zone of ZONES) {
      // Dates whose offset at 12:00 UTC differs from the day before, and their neighbours.
      let before = offsetMinutes(Date.UTC(1990, 0, 1, 12), zone);
      for (let t = Date.UTC(1990, 0, 2, 12); t < Date.UTC(2036, 0, 1); t += 86_400_000) {
        const now = offsetMinutes(t, zone);
        if (now === before) continue;
        before = now;
        const date = new Date(t).toISOString().slice(0, 10);
        for (const d of [addDays(date, -1), date, addDays(date, 1)]) {
          atEachNow(() => checkDay(d, zone));
          checked++;
        }
      }
    }
    // Havana alone changes twice a year in most years.
    expect(checked).toBeGreaterThan(1000);
  });

  it('chains days on random dates, 1980-2040', async () => {
    // fast-check 5 reports a failure by rejecting the promise fc.assert returns.
    await fc.assert(
      fc.property(fc.constantFrom(...ZONES), fc.integer({ min: 0, max: 365 * 60 }), fc.constantFrom(...NOWS), (zone, offset, now) => {
        Settings.now = () => now;
        checkDay(addDays('1980-01-01', offset), zone);
      }),
      { numRuns: 1000 },
    );
  });

  it('gives a skipped date no length (Apia skipped 2011-12-30)', () => {
    const start = startOfLocalDay('2011-12-30', 'Pacific/Apia');
    expect(endOfLocalDay('2011-12-30', 'Pacific/Apia')).toBe(start);
    expect(endOfLocalDay('2011-12-29', 'Pacific/Apia')).toBe(start);
    expect(localDateOf(start, 'Pacific/Apia')).toBe('2011-12-31');
    expect(nextLocalMidnight(start, 'Pacific/Apia')).toBe(endOfLocalDay('2011-12-31', 'Pacific/Apia'));
  });
});
