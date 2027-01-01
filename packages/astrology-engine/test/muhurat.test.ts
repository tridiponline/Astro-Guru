import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { Settings } from 'luxon';
import {
  addDays,
  computePanchang,
  findMuhurat,
  rankWindows,
  tithiNumbersInGroup,
  utcOffsetStretches,
} from '../src';
import { intersect, normalize, splitAt, subtract, type Span } from '../src/muhurat/intervals';
import { BRAHMA_IN_SPAN, brahmaInSpanDelhi, brahmaInSpanVardo, creditedBrahma, OPEN_CRITERIA } from './helpers/pinned';

const DELHI = { latitude: 28.6139, longitude: 77.209 };

describe('interval arithmetic', () => {
  const spanArb = fc.tuple(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 30 })).map(([s, len]): Span => ({ start: s, end: s + len }));
  const inAny = (spans: Span[], t: number) => spans.some((s) => s.start <= t && t < s.end);

  it('intersect, subtract and split agree with point membership', async () => {
    // fast-check 5 reports a failure by rejecting the promise fc.assert returns, so it is awaited.
    await fc.assert(
      fc.property(fc.array(spanArb, { maxLength: 6 }), fc.array(spanArb, { maxLength: 6 }), fc.array(fc.integer({ min: 0, max: 130 }), { maxLength: 5 }), (a, b, cuts) => {
        const I = intersect(a, b);
        const D = subtract(a, b);
        for (let t = 0; t < 135; t += 0.5) {
          expect(inAny(I, t)).toBe(inAny(a, t) && inAny(b, t));
          expect(inAny(D, t)).toBe(inAny(a, t) && !inAny(b, t));
        }
        const S = splitAt(normalize(a), cuts);
        expect(S.reduce((n, s) => n + (s.end - s.start), 0)).toBe(normalize(a).reduce((n, s) => n + (s.end - s.start), 0));
        for (const s of S) for (const c of cuts) expect(c > s.start && c < s.end).toBe(false);
      }),
      { numRuns: 200 },
    );
  });
});

describe('Muhurat planner', () => {
  it('excludes Rikta tithis and Amavasya by default', () => {
    expect(tithiNumbersInGroup('rikta')).toEqual([4, 19, 9, 24, 14, 29]);
    const r = findMuhurat({ startDate: '2026-01-15', days: 7, location: DELHI, timeZone: 'Asia/Kolkata' });
    for (const w of r.windows) for (const s of w.segments) expect([4, 9, 14, 19, 24, 29, 30]).not.toContain(s.tithi.number);
    // Mauni Amavasya (2026-01-18 in Delhi) yields nothing by default.
    expect(r.windows.filter((w) => w.segments.some((s) => s.tithi.key === 'amavasya'))).toEqual([]);
  });

  it('Thursday 15 Jan 2026, Delhi: Rahu Kaal and Yamaganda are removed, Abhijit is credited', () => {
    const r = findMuhurat({ startDate: '2026-01-15', days: 1, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { excludeTithis: [] } });
    const day = r.windows.filter((w) => w.date === '2026-01-15');
    expect(day.length).toBeGreaterThan(0);
    const abhijit = day.flatMap((w) => w.segments).filter((s) => s.factors.some((f) => f.kind === 'period' && f.key === 'abhijit-muhurta'));
    expect(abhijit.length).toBeGreaterThan(0);
    expect(abhijit[0]!.score).toBe(2); // Abhijit inside an auspicious Choghadiya
    expect(rankWindows(day)[0]!.bestScore).toBe(2);
  });

  it('does not credit Abhijit on Wednesdays', () => {
    const r = findMuhurat({ startDate: '2026-01-14', days: 1, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { excludeTithis: [], choghadiyaQualities: [] } });
    expect(r.windows.flatMap((w) => w.segments).some((s) => s.factors.some((f) => f.key === 'abhijit-muhurta'))).toBe(false);
  });

  it('skips polar days without sunrise and excluded weekdays, and reports why', () => {
    const tromso = findMuhurat({ startDate: '2026-12-20', days: 2, location: { latitude: 69.6496, longitude: 18.956 }, timeZone: 'Europe/Oslo' });
    expect(tromso.skippedDays.map((d) => d.reason)).toEqual(['no-sunrise', 'no-sunrise']);
    // Transition days (audit CALC-2): a day with a sunrise is never reported as 'no-sunrise'.
    const TROMSO = { latitude: 69.6492, longitude: 18.9553 };
    const may = findMuhurat({ startDate: '2026-05-17', days: 3, location: TROMSO, timeZone: 'Europe/Oslo' });
    expect(may.skippedDays).toEqual([
      { date: '2026-05-18', reason: 'no-sunset-after-sunrise' },
      { date: '2026-05-19', reason: 'no-sunrise' },
    ]);
    const nov = findMuhurat({ startDate: '2026-11-26', days: 3, location: TROMSO, timeZone: 'Europe/Oslo' });
    expect(nov.skippedDays).toEqual([
      { date: '2026-11-27', reason: 'no-next-sunrise' },
      { date: '2026-11-28', reason: 'no-sunrise' },
    ]);
    const r = findMuhurat({ startDate: '2026-01-15', days: 3, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { excludeWeekdays: ['friday'] } });
    expect(r.skippedDays).toEqual([{ date: '2026-01-16', reason: 'weekday-excluded' }]);
    expect(r.method.rules).toContain('abhijit-wednesday');
  });

  it('searches the first day after the polar night from its sunrise to the next sunrise (Tromsø 2026-01-15)', () => {
    const open = { avoidPeriods: [], choghadiyaQualities: [], localTimeWindow: null, excludeTithis: [], minDurationMinutes: 1 };
    const r = findMuhurat({ startDate: '2026-01-15', days: 1, location: { latitude: 69.6492, longitude: 18.9553 }, timeZone: 'Europe/Oslo', criteria: open });
    expect(r.skippedDays).toEqual([]);
    expect(r.windows.map((w) => [w.date, w.start, w.end])).toEqual([['2026-01-15', '2026-01-15T11:29:05+01:00', '2026-01-16T11:13:13+01:00']]);
  });

  // Audit CALC-3: the search span is sunrise → next sunrise, and the Brahma
  // Muhurta inside it is the 14th of 15 muhurtas of that night; outside the
  // polar regions the next date's Panchang lists the same one. Before the fix
  // the preference never scored.
  // The pinned values and the comparisons are shared with the calculation
  // verification register (helpers/pinned.ts).
  it('credits the Brahma Muhurta before the next sunrise, exactly as the next date’s Panchang gives it', () => {
    const D = BRAHMA_IN_SPAN.delhi;
    const open = OPEN_CRITERIA;
    const { result: r, days } = brahmaInSpanDelhi();
    expect(r.skippedDays).toEqual([]);
    expect(r.method.rules).toContain('brahma-before-next-sunrise');
    const dates = [...new Set(r.windows.map((w) => w.date))];
    expect(dates).toEqual(Array.from({ length: D.days }, (_, i) => addDays(D.startDate, i)));
    expect(days.map((d) => d.date)).toEqual(dates);
    for (const { date, credited, nextBrahma, nextPanchang: next } of days) {
      expect(credited, date).not.toBeNull();
      expect(credited!.contiguous, date).toBe(true);
      expect(nextBrahma, date).not.toBeNull();
      expect(credited!.range, date).toEqual(nextBrahma);
      // The Today screen keeps its own definition: that date's Brahma Muhurta is before its sunrise.
      const own = computePanchang({ date, location: D.location, timeZone: D.timeZone });
      // The next date begins at this day's next sunrise, so its Brahma Muhurta is this day's night's.
      expect(next.sun.sunrise, date).toBe(own.sun.nextSunrise);
      expect(Date.parse(own.periods.find((x) => x.key === 'brahma-muhurta')!.end)).toBeLessThanOrEqual(Date.parse(own.sun.sunrise!));
    }
    // 2026-01-15's search span (07:14:58 → 07:14:51 next day) holds 2026-01-16's Brahma Muhurta, 05:27–06:20.
    expect(creditedBrahma(r, D.startDate)!.range).toEqual(D.first);
    // Without the preference nothing is credited for it.
    const plain = findMuhurat({ startDate: D.startDate, days: 2, location: D.location, timeZone: D.timeZone, criteria: { ...open, preferPeriods: [] } });
    expect(plain.windows.flatMap((w) => w.segments).some((s) => s.factors.some((f) => f.key === 'brahma-muhurta'))).toBe(false);
    // Avoiding it removes the same interval from the span.
    const avoided = findMuhurat({ startDate: D.startDate, days: 1, location: D.location, timeZone: D.timeZone, criteria: { ...open, avoidPeriods: ['brahma-muhurta'] } });
    expect(avoided.windows.map((w) => [w.start, w.end])).toEqual([
      ['2026-01-15T07:14:58+05:30', D.first[0]],
      [D.first[1], '2026-01-16T07:14:51+05:30'],
    ]);
  });

  // Review of the CALC-3 fix: the Brahma Muhurta in a day's span belongs to the
  // day's own night, also where the next date does not begin at the next
  // sunrise. Vardø, 2026-05-14 (USNO: rise 00:29, set 23:47, rise 23:56, and no
  // sunrise on 05-15; usno-rise-set-polar-edges.json): the span is 00:28:56 →
  // 23:56:14 on one civil date, and 05-15 has no Brahma Muhurta of its own.
  it('credits the Brahma Muhurta of the day’s own night when the next sunrise is on the same date (Vardø 2026-05-14)', () => {
    const V = BRAHMA_IN_SPAN.vardo;
    const tz = V.timeZone;
    const open = OPEN_CRITERIA;
    const { result: r, credited, night, ownNight } = brahmaInSpanVardo();
    expect(r.skippedDays).toEqual([]);
    expect(r.windows.map((w) => [w.start, w.end])).toEqual([['2026-05-14T00:28:56+02:00', V.night[1]]]);
    expect(credited).not.toBeNull();
    expect(credited!.contiguous).toBe(true);
    // 14th of the 15 parts of the night 23:46:35 → 23:56:14 (38.6 s each).
    expect(night).toEqual(V.night);
    expect(credited!.range).toEqual(ownNight);
    expect(credited!.range).toEqual(V.credited);
    const may15 = computePanchang({ date: addDays(V.date, 1), location: V.location, timeZone: tz });
    expect(may15.sun.sunrise).toBeNull();
    expect(may15.periods).toEqual([]);
    // Avoiding it removes that interval; the 39 s left before sunrise is under the 1-minute minimum.
    const avoided = findMuhurat({ startDate: V.date, days: 1, location: V.location, timeZone: tz, criteria: { ...open, avoidPeriods: ['brahma-muhurta'] } });
    expect(avoided.windows.map((w) => [w.start, w.end])).toEqual([['2026-05-14T00:28:56+02:00', V.credited[0]]]);
  });

  // Found by the brute-force oracle (muhurat-property.test.ts, audit TEST-5): the API accepts repeated
  // qualities, and three entries were read as "all three", so nothing was restricted.
  it('restricts to the named Choghadiya qualities even when they are repeated', () => {
    const base = { startDate: '2026-01-15', days: 2, location: DELHI, timeZone: 'Asia/Kolkata' };
    const once = findMuhurat({ ...base, criteria: { choghadiyaQualities: ['auspicious'] } });
    const repeated = findMuhurat({ ...base, criteria: { choghadiyaQualities: ['auspicious', 'auspicious', 'auspicious'] } });
    expect(once.windows.length).toBeGreaterThan(0);
    expect(repeated.windows).toEqual(once.windows);
    for (const s of repeated.windows.flatMap((w) => w.segments)) expect(s.choghadiya?.quality).toBe('auspicious');
    const twoOfThree = findMuhurat({ ...base, criteria: { choghadiyaQualities: ['neutral', 'auspicious', 'neutral'] } });
    expect(twoOfThree.windows.flatMap((w) => w.segments).every((s) => s.choghadiya?.quality !== 'inauspicious')).toBe(true);
  });

  // Found by the brute-force oracle (audit TEST-5): on daylight-saving days the clock window used
  // Luxon's reading of a local time, which moves a skipped time an hour later and picks one of the
  // two readings of a repeated time. The window now holds the instants whose local clock reads
  // inside it.
  describe('local clock window on daylight-saving days', () => {
    const NEW_YORK = { location: { latitude: 40.7128, longitude: -74.006 }, timeZone: 'America/New_York' };
    const open = { avoidPeriods: [], choghadiyaQualities: [], excludeTithis: [], preferPeriods: [], minDurationMinutes: 1 };
    const spans = (startDate: string, window: { start: string; end: string }, place = NEW_YORK) =>
      findMuhurat({ startDate, days: 1, ...place, criteria: { ...open, localTimeWindow: window } }).windows.map((w) => [w.start, w.end]);

    it('clocks jump from 02:00 to 03:00 (New York, 2026-03-08, in the Hindu day of 03-07)', () => {
      // Before the fix: 03:30–05:00, missing 03:00–03:30, when the clock reads 03:00–03:29.
      expect(spans('2026-03-07', { start: '02:30', end: '05:00' })).toEqual([['2026-03-08T03:00:00-04:00', '2026-03-08T05:00:00-04:00']]);
      // Before the fix: until 03:30, including 03:00–03:30, when the clock reads 03:00–03:29.
      expect(spans('2026-03-07', { start: '22:00', end: '02:30' })).toEqual([['2026-03-07T22:00:00-05:00', '2026-03-08T03:00:00-04:00']]);
      // The hour the clock skips is never inside.
      expect(spans('2026-03-07', { start: '02:00', end: '02:45' })).toEqual([]);
      const sydney = { location: { latitude: -33.8688, longitude: 151.2093 }, timeZone: 'Australia/Sydney' };
      expect(spans('2026-10-03', { start: '02:15', end: '04:00' }, sydney)).toEqual([['2026-10-04T03:00:00+11:00', '2026-10-04T04:00:00+11:00']]);
    });

    it('clocks go back from 02:00 to 01:00 (New York, 2026-11-01, in the Hindu day of 10-31): the repeated hour counts twice', () => {
      // Before the fix: only one of the two, and which one depended on the date the search ran:
      // Luxon reads a repeated local time with the zone's UTC offset at the current moment.
      const realNow = Settings.now;
      try {
        for (const today of ['2026-07-01T12:00:00Z', '2027-01-01T12:00:00Z']) {
          Settings.now = () => Date.parse(today);
          expect(spans('2026-10-31', { start: '01:00', end: '01:30' }), `run on ${today}`).toEqual([
            ['2026-11-01T01:00:00-04:00', '2026-11-01T01:30:00-04:00'],
            ['2026-11-01T01:00:00-05:00', '2026-11-01T01:30:00-05:00'],
          ]);
        }
      } finally {
        Settings.now = realNow;
      }
      // Before the fix: one span 00:30 EDT–01:30 EST, including 01:30–02:00 EDT, when the clock reads 01:30–01:59.
      expect(spans('2026-10-31', { start: '00:30', end: '01:30' })).toEqual([
        ['2026-11-01T00:30:00-04:00', '2026-11-01T01:30:00-04:00'],
        ['2026-11-01T01:00:00-05:00', '2026-11-01T01:30:00-05:00'],
      ]);
    });

    it('splits time where the zone changes its UTC offset', () => {
      const from = Date.parse('2026-03-08T05:00:00Z');
      const to = Date.parse('2026-03-09T05:00:00Z');
      expect(utcOffsetStretches(from, to, 'America/New_York')).toEqual([
        { start: from, end: Date.parse('2026-03-08T07:00:00Z'), offsetMs: -5 * 3_600_000 },
        { start: Date.parse('2026-03-08T07:00:00Z'), end: to, offsetMs: -4 * 3_600_000 },
      ]);
      expect(utcOffsetStretches(from, to, 'Asia/Kolkata')).toEqual([{ start: from, end: to, offsetMs: 5.5 * 3_600_000 }]);
      expect(utcOffsetStretches(to, from, 'Asia/Kolkata')).toEqual([]);
    });
  });

  it('rejects invalid input', () => {
    expect(() => findMuhurat({ startDate: '2026-01-15', days: 0, location: DELHI, timeZone: 'Asia/Kolkata' })).toThrow(RangeError);
    expect(() => findMuhurat({ startDate: '2026-01-15', days: 63, location: DELHI, timeZone: 'Asia/Kolkata' })).toThrow(RangeError);
    expect(() => findMuhurat({ startDate: '2026-01-15', days: 1, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { localTimeWindow: { start: '6', end: '21:00' } } })).toThrow(RangeError);
    expect(() => findMuhurat({ startDate: '2026-01-15', days: 1, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { excludeTithis: [31] } })).toThrow(RangeError);
  });
});
