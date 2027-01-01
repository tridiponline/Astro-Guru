import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  addDays,
  brahmaMuhurta,
  computePanchang,
  hinduDayBounds,
  findMuhurat,
  localDateOf,
  rankWindows,
  tithiNumbersInGroup,
  toLocalIso,
  NAKSHATRA_KEYS,
  VARA_KEYS,
  type Panchang,
  type Quality,
} from '../src';
import { intersect, normalize, splitAt, subtract, type Span } from '../src/muhurat/intervals';

const DELHI = { latitude: 28.6139, longitude: 77.209 };

describe('interval arithmetic', () => {
  const spanArb = fc.tuple(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 30 })).map(([s, len]): Span => ({ start: s, end: s + len }));
  const inAny = (spans: Span[], t: number) => spans.some((s) => s.start <= t && t < s.end);

  it('intersect, subtract and split agree with point membership', () => {
    fc.assert(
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
  it('credits the Brahma Muhurta before the next sunrise, exactly as the next date’s Panchang gives it', () => {
    const open = { avoidPeriods: [], choghadiyaQualities: [], localTimeWindow: null, excludeTithis: [], minDurationMinutes: 1 };
    const r = findMuhurat({ startDate: '2026-01-15', days: 14, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { ...open, preferPeriods: ['brahma-muhurta'] } });
    expect(r.skippedDays).toEqual([]);
    expect(r.method.rules).toContain('brahma-before-next-sunrise');
    const dates = [...new Set(r.windows.map((w) => w.date))];
    expect(dates).toEqual(Array.from({ length: 14 }, (_, i) => addDays('2026-01-15', i)));
    for (const date of dates) {
      const credited = r.windows
        .filter((w) => w.date === date)
        .flatMap((w) => w.segments)
        .filter((s) => s.factors.some((f) => f.kind === 'period' && f.key === 'brahma-muhurta'));
      expect(credited.length, date).toBeGreaterThan(0);
      const next = computePanchang({ date: addDays(date, 1), location: DELHI, timeZone: 'Asia/Kolkata' });
      const bm = next.periods.find((x) => x.key === 'brahma-muhurta')!;
      expect(credited[0]!.start, date).toBe(bm.start);
      expect(credited.at(-1)!.end, date).toBe(bm.end);
      for (let i = 1; i < credited.length; i++) expect(credited[i]!.start).toBe(credited[i - 1]!.end);
      // The Today screen keeps its own definition: that date's Brahma Muhurta is before its sunrise.
      const own = computePanchang({ date, location: DELHI, timeZone: 'Asia/Kolkata' });
      // The next date begins at this day's next sunrise, so its Brahma Muhurta is this day's night's.
      expect(next.sun.sunrise, date).toBe(own.sun.nextSunrise);
      expect(Date.parse(own.periods.find((x) => x.key === 'brahma-muhurta')!.end)).toBeLessThanOrEqual(Date.parse(own.sun.sunrise!));
    }
    // 2026-01-15's search span (07:14:58 → 07:14:51 next day) holds 2026-01-16's Brahma Muhurta, 05:27–06:20.
    const first = r.windows[0]!.segments.filter((s) => s.factors.some((f) => f.key === 'brahma-muhurta'));
    expect([first[0]!.start, first.at(-1)!.end]).toEqual(['2026-01-16T05:27:02+05:30', '2026-01-16T06:20:56+05:30']);
    // Without the preference nothing is credited for it.
    const plain = findMuhurat({ startDate: '2026-01-15', days: 2, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { ...open, preferPeriods: [] } });
    expect(plain.windows.flatMap((w) => w.segments).some((s) => s.factors.some((f) => f.key === 'brahma-muhurta'))).toBe(false);
    // Avoiding it removes the same interval from the span.
    const avoided = findMuhurat({ startDate: '2026-01-15', days: 1, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { ...open, avoidPeriods: ['brahma-muhurta'] } });
    expect(avoided.windows.map((w) => [w.start, w.end])).toEqual([
      ['2026-01-15T07:14:58+05:30', '2026-01-16T05:27:02+05:30'],
      ['2026-01-16T06:20:56+05:30', '2026-01-16T07:14:51+05:30'],
    ]);
  });

  // Review of the CALC-3 fix: the Brahma Muhurta in a day's span belongs to the
  // day's own night, also where the next date does not begin at the next
  // sunrise. Vardø, 2026-05-14 (USNO: rise 00:29, set 23:47, rise 23:56, and no
  // sunrise on 05-15; usno-rise-set-polar-edges.json): the span is 00:28:56 →
  // 23:56:14 on one civil date, and 05-15 has no Brahma Muhurta of its own.
  it('credits the Brahma Muhurta of the day’s own night when the next sunrise is on the same date (Vardø 2026-05-14)', () => {
    const VARDO = { latitude: 70.3705, longitude: 31.1107 };
    const tz = 'Europe/Oslo';
    const open = { avoidPeriods: [], choghadiyaQualities: [], localTimeWindow: null, excludeTithis: [], minDurationMinutes: 1 };
    const r = findMuhurat({ startDate: '2026-05-14', days: 1, location: VARDO, timeZone: tz, criteria: { ...open, preferPeriods: ['brahma-muhurta'] } });
    expect(r.skippedDays).toEqual([]);
    expect(r.windows.map((w) => [w.start, w.end])).toEqual([['2026-05-14T00:28:56+02:00', '2026-05-14T23:56:14+02:00']]);
    const credited = r.windows[0]!.segments.filter((s) => s.factors.some((f) => f.kind === 'period' && f.key === 'brahma-muhurta'));
    // 14th of the 15 parts of the night 23:46:35 → 23:56:14 (38.6 s each).
    const b = hinduDayBounds('2026-05-14', tz, VARDO);
    expect([b.sunset, b.nextSunrise].map((x) => toLocalIso(x!, tz))).toEqual(['2026-05-14T23:46:35+02:00', '2026-05-14T23:56:14+02:00']);
    const own = brahmaMuhurta(b.sunset!, b.nextSunrise!);
    expect([credited[0]!.start, credited.at(-1)!.end]).toEqual([toLocalIso(own.startMs, tz), toLocalIso(own.endMs, tz)]);
    expect([credited[0]!.start, credited.at(-1)!.end]).toEqual(['2026-05-14T23:54:57+02:00', '2026-05-14T23:55:35+02:00']);
    const may15 = computePanchang({ date: '2026-05-15', location: VARDO, timeZone: tz });
    expect(may15.sun.sunrise).toBeNull();
    expect(may15.periods).toEqual([]);
    // Avoiding it removes that interval; the 39 s left before sunrise is under the 1-minute minimum.
    const avoided = findMuhurat({ startDate: '2026-05-14', days: 1, location: VARDO, timeZone: tz, criteria: { ...open, avoidPeriods: ['brahma-muhurta'] } });
    expect(avoided.windows.map((w) => [w.start, w.end])).toEqual([['2026-05-14T00:28:56+02:00', '2026-05-14T23:54:57+02:00']]);
  });

  it('rejects invalid input', () => {
    expect(() => findMuhurat({ startDate: '2026-01-15', days: 0, location: DELHI, timeZone: 'Asia/Kolkata' })).toThrow(RangeError);
    expect(() => findMuhurat({ startDate: '2026-01-15', days: 63, location: DELHI, timeZone: 'Asia/Kolkata' })).toThrow(RangeError);
    expect(() => findMuhurat({ startDate: '2026-01-15', days: 1, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { localTimeWindow: { start: '6', end: '21:00' } } })).toThrow(RangeError);
    expect(() => findMuhurat({ startDate: '2026-01-15', days: 1, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { excludeTithis: [31] } })).toThrow(RangeError);
  });

  it('every window satisfies every criterion (property test against an independent Panchang)', () => {
    const places = [
      { location: DELHI, timeZone: 'Asia/Kolkata' },
      { location: { latitude: 40.7128, longitude: -74.006 }, timeZone: 'America/New_York' },
      { location: { latitude: -33.8688, longitude: 151.2093 }, timeZone: 'Australia/Sydney' },
    ];
    const qualities: Quality[] = ['auspicious', 'neutral', 'inauspicious'];
    const hhmm = fc.tuple(fc.integer({ min: 0, max: 23 }), fc.constantFrom(0, 15, 30, 45)).map(([h, m]) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    const criteriaArb = fc.record({
      avoidPeriods: fc.subarray(['rahu-kaal', 'yamaganda', 'gulika-kaal', 'dur-muhurtam', 'abhijit-muhurta', 'brahma-muhurta'] as const).map((x) => [...x]),
      choghadiyaQualities: fc.subarray(qualities).map((x) => [...x]),
      localTimeWindow: fc.option(fc.record({ start: hhmm, end: hhmm }), { nil: null }),
      excludeTithis: fc.subarray(Array.from({ length: 30 }, (_, i) => i + 1), { maxLength: 10 }).map((x) => [...x]),
      includeNakshatras: fc.subarray([...NAKSHATRA_KEYS], { maxLength: 6 }).map((x) => [...x]),
      excludeNakshatras: fc.subarray([...NAKSHATRA_KEYS], { maxLength: 4 }).map((x) => [...x]),
      excludeWeekdays: fc.subarray([...VARA_KEYS], { maxLength: 2 }).map((x) => [...x]),
      preferPeriods: fc.subarray(['abhijit-muhurta', 'vijaya-muhurta', 'brahma-muhurta'] as const).map((x) => [...x]),
      minDurationMinutes: fc.integer({ min: 1, max: 120 }),
    });
    const dateArb = fc.integer({ min: 0, max: 3650 }).map((d) => new Date(Date.UTC(2020, 0, 1) + d * 86_400_000).toISOString().slice(0, 10));

    fc.assert(
      fc.property(fc.constantFrom(...places), dateArb, criteriaArb, (place, startDate, criteria) => {
        const r = findMuhurat({ startDate, days: 2, ...place, criteria });
        const panchangs = new Map<string, Panchang>();
        const panchang = (date: string) => {
          if (!panchangs.has(date)) panchangs.set(date, computePanchang({ date, location: place.location, timeZone: place.timeZone }));
          return panchangs.get(date)!;
        };
        for (const w of r.windows) {
          const p = panchang(w.date);
          const ws = Date.parse(w.start);
          const we = Date.parse(w.end);
          expect(we - ws).toBeGreaterThanOrEqual(criteria.minDurationMinutes * 60_000 - 1000);
          expect(ws).toBeGreaterThanOrEqual(Date.parse(p.sun.sunrise!) - 1000);
          expect(we).toBeLessThanOrEqual(Date.parse(p.sun.nextSunrise!) + 1000);
          expect(criteria.excludeWeekdays).not.toContain(w.vara);
          // The day's periods: this date's Panchang, except Brahma Muhurta, which is the one of the day's own night.
          // Outside the polar regions the next date begins at this day's next sunrise (the same instant) and lists it.
          const next = panchang(addDays(w.date, 1));
          expect(next.sun.sunrise).toBe(p.sun.nextSunrise);
          const dayPeriods = [...p.periods.filter((x) => x.key !== 'brahma-muhurta'), ...next.periods.filter((x) => x.key === 'brahma-muhurta')];
          const preferred = dayPeriods.filter((x) => x.note !== 'not-observed-on-wednesday' && (criteria.preferPeriods as string[]).includes(x.key));
          for (const s of w.segments) {
            const mid = (Date.parse(s.start) + Date.parse(s.end)) / 2;
            const inside = preferred.filter((x) => Date.parse(x.start) <= mid && mid < Date.parse(x.end)).map((x) => x.key);
            const credited = s.factors.filter((f) => f.kind === 'period').map((f) => f.key);
            expect(credited.sort()).toEqual(inside.sort());
          }
          // Probe instants across the window, away from second-rounding at the edges.
          for (let k = 0; k <= 8; k++) {
            const t = ws + 1000 + ((we - ws - 2000) * k) / 8;
            const at = <T extends { start: string; end: string }>(xs: T[]) => xs.filter((x) => Date.parse(x.start) <= t && t < Date.parse(x.end));
            for (const x of at(dayPeriods)) expect(criteria.avoidPeriods).not.toContain(x.key);
            if (criteria.choghadiyaQualities.length > 0 && criteria.choghadiyaQualities.length < 3) {
              expect(criteria.choghadiyaQualities).toContain(at(p.choghadiya)[0]!.quality);
            }
            const tithi = at(p.tithi)[0]!;
            expect(criteria.excludeTithis).not.toContain(tithi.number);
            const nak = at(p.nakshatra)[0]!;
            expect(criteria.excludeNakshatras).not.toContain(nak.key);
            if (criteria.includeNakshatras.length) expect(criteria.includeNakshatras).toContain(nak.key);
            if (criteria.localTimeWindow) {
              const local = new Date(t).toLocaleTimeString('en-GB', { timeZone: place.timeZone, hour: '2-digit', minute: '2-digit', hour12: false });
              const { start, end } = criteria.localTimeWindow;
              const inside = end <= start ? local >= start || local < end : local >= start && local < end;
              expect(inside, `${local} in ${start}-${end} on ${localDateOf(t, place.timeZone)}`).toBe(true);
            }
          }
        }
      }),
      { numRuns: 40 },
    );
  }, 120_000);
});
