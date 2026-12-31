import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { computePanchang, findMuhurat, localDateOf, rankWindows, tithiNumbersInGroup, NAKSHATRA_KEYS, VARA_KEYS, type MuhuratCriteria, type Quality } from '../src';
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
    const r = findMuhurat({ startDate: '2026-01-15', days: 3, location: DELHI, timeZone: 'Asia/Kolkata', criteria: { excludeWeekdays: ['friday'] } });
    expect(r.skippedDays).toEqual([{ date: '2026-01-16', reason: 'weekday-excluded' }]);
    expect(r.method.rules).toContain('abhijit-wednesday');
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
      avoidPeriods: fc.subarray(['rahu-kaal', 'yamaganda', 'gulika-kaal', 'dur-muhurtam', 'abhijit-muhurta'] as const).map((x) => [...x]),
      choghadiyaQualities: fc.subarray(qualities).map((x) => [...x]),
      localTimeWindow: fc.option(fc.record({ start: hhmm, end: hhmm }), { nil: null }),
      excludeTithis: fc.subarray(Array.from({ length: 30 }, (_, i) => i + 1), { maxLength: 10 }).map((x) => [...x]),
      includeNakshatras: fc.subarray([...NAKSHATRA_KEYS], { maxLength: 6 }).map((x) => [...x]),
      excludeNakshatras: fc.subarray([...NAKSHATRA_KEYS], { maxLength: 4 }).map((x) => [...x]),
      excludeWeekdays: fc.subarray([...VARA_KEYS], { maxLength: 2 }).map((x) => [...x]),
      preferPeriods: fc.constant(['abhijit-muhurta', 'vijaya-muhurta'] as MuhuratCriteria['preferPeriods']),
      minDurationMinutes: fc.integer({ min: 1, max: 120 }),
    });
    const dateArb = fc.integer({ min: 0, max: 3650 }).map((d) => new Date(Date.UTC(2020, 0, 1) + d * 86_400_000).toISOString().slice(0, 10));

    fc.assert(
      fc.property(fc.constantFrom(...places), dateArb, criteriaArb, (place, startDate, criteria) => {
        const r = findMuhurat({ startDate, days: 2, ...place, criteria });
        for (const w of r.windows) {
          const p = computePanchang({ date: w.date, location: place.location, timeZone: place.timeZone });
          const ws = Date.parse(w.start);
          const we = Date.parse(w.end);
          expect(we - ws).toBeGreaterThanOrEqual(criteria.minDurationMinutes * 60_000 - 1000);
          expect(ws).toBeGreaterThanOrEqual(Date.parse(p.sun.sunrise!) - 1000);
          expect(we).toBeLessThanOrEqual(Date.parse(p.sun.nextSunrise!) + 1000);
          expect(criteria.excludeWeekdays).not.toContain(w.vara);
          // Probe instants across the window, away from second-rounding at the edges.
          for (let k = 0; k <= 8; k++) {
            const t = ws + 1000 + ((we - ws - 2000) * k) / 8;
            const at = <T extends { start: string; end: string }>(xs: T[]) => xs.filter((x) => Date.parse(x.start) <= t && t < Date.parse(x.end));
            for (const x of at(p.periods)) expect(criteria.avoidPeriods).not.toContain(x.key);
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
