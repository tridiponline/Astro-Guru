import { describe, expect, it } from 'vitest';
import { hinduDayBounds } from '../src/panchang/dayBoundaries';
import { computeDaySummary } from '../src/panchang/daySummary';
import { computePanchang, type Panchang } from '../src/panchang/panchang';
import { choghadiya, horas, dayParts, type DayBoundaries } from '../src/panchang/periods';
import { karanaKey, tithiKey } from '../src/panchang/tables';
import { addDays, endOfLocalDay, localDateOf, startOfLocalDay } from '../src/time';

const DELHI = { latitude: 28.6139, longitude: 77.209 };
const IST = 'Asia/Kolkata';
const ms = (iso: string) => Date.parse(iso);

function delhi(date: string): Panchang {
  return computePanchang({ date, location: DELHI, timeZone: IST });
}

describe('Panchang structure', () => {
  const dates = ['2026-01-15', '2026-03-19', '2026-05-31', '2026-08-28', '2026-11-08'];
  for (const date of dates) {
    it(`limbs are contiguous and cover sunrise→next sunrise (${date})`, () => {
      const p = delhi(date);
      const rise = ms(p.sun.sunrise!);
      const next = ms(p.sun.nextSunrise!);
      for (const list of [p.tithi, p.nakshatra, p.yoga, p.karana, p.moonSign, p.sunSign]) {
        expect(list.length).toBeGreaterThan(0);
        expect(ms(list[0]!.start)).toBeLessThanOrEqual(rise);
        expect(ms(list[list.length - 1]!.end)).toBeGreaterThanOrEqual(next);
        for (let i = 1; i < list.length; i++) expect(list[i]!.start).toBe(list[i - 1]!.end);
      }
      // Consecutive numbering (mod cycle length)
      for (let i = 1; i < p.tithi.length; i++) expect(p.tithi[i]!.number).toBe((p.tithi[i - 1]!.number % 30) + 1);
      for (let i = 1; i < p.nakshatra.length; i++) expect(p.nakshatra[i]!.number).toBe((p.nakshatra[i - 1]!.number % 27) + 1);
      // Day periods lie inside the day (Brahma muhurta before sunrise, Nishita at night)
      for (const per of p.periods) {
        if (per.key === 'brahma-muhurta') expect(ms(per.end)).toBeLessThanOrEqual(rise + 1000);
        else expect(ms(per.start)).toBeGreaterThanOrEqual(rise - 1000);
        expect(ms(per.end)).toBeLessThanOrEqual(next + 1000);
      }
      expect(p.choghadiya).toHaveLength(16);
      expect(p.hora).toHaveLength(24);
      expect(p.warnings).toEqual([]);
    });
  }

  it('reports the method used', () => {
    const p = delhi('2026-01-15');
    expect(p.method.ayanamsa.system).toBe('lahiri');
    expect(p.method.ayanamsa.degrees).toBeGreaterThan(24.2);
    expect(p.method.ayanamsa.degrees).toBeLessThan(24.25);
    expect(p.method.riseSet).toBe('upper-limb-refracted');
  });
});

describe('Panchang calendar facts', () => {
  it('2026-01-15 Delhi: Thursday, Krishna Dwadashi, Pausha (amanta) / Magha (purnimanta), VS 2082, Shaka 1947', () => {
    const p = delhi('2026-01-15');
    expect(p.vara.key).toBe('thursday');
    expect(p.tithi[0]).toMatchObject({ key: 'dwadashi', paksha: 'krishna', number: 27 });
    expect(p.lunarMonth.amanta).toEqual({ key: 'pausha', adhika: false });
    expect(p.lunarMonth.purnimanta).toEqual({ key: 'magha', adhika: false });
    expect(p.samvat).toEqual({ vikram: 2082, shaka: 1947 });
    // Sunrise agrees with USNO (07:15) and the new moon ending the month with USNO (Jan 19 01:22 IST)
    expect(p.sun.sunrise!.slice(11, 16)).toBe('07:14');
    expect(p.lunarMonth.newMoonEnd.slice(0, 16)).toBe('2026-01-19T01:21');
  });

  // Audit CALC-9. Published calendars are said to mark 19 Mar 2026 as the New
  // Year (Gudi Padwa / Ugadi); that is an observance rule for a kshaya
  // Pratipada and is not applied. This pins the documented "at sunrise" rule.
  it('2026-03-19 Delhi: Chaitra Shukla Pratipada is kshaya, so month and samvat change at the next sunrise', () => {
    const p = delhi('2026-03-19');
    // Amavasya at sunrise (06:26); Pratipada begins at the new moon, USNO 2026-03-19 01:23 UT = 06:53 IST
    // (usno-moon-phases.json), and ends before the next sunrise.
    expect(p.tithi.map((t) => t.number)).toEqual([30, 1, 2]);
    const pratipada = p.tithi[1]!;
    expect(pratipada.start.slice(0, 16)).toBe('2026-03-19T06:53');
    expect(Date.parse(pratipada.start)).toBeGreaterThan(Date.parse(p.sun.sunrise!));
    expect(Date.parse(pratipada.end)).toBeLessThan(Date.parse(p.sun.nextSunrise!));
    expect(p.lunarMonth.amanta).toEqual({ key: 'phalguna', adhika: false });
    expect(p.samvat).toEqual({ vikram: 2082, shaka: 1947 });
    expect(p.method.samvat).toMatch(/taken at sunrise/);
    expect(p.method.samvat).toMatch(/kshaya/);
    expect(p.method.lunarMonth).toMatch(/^The month in force at sunrise/);

    const next = delhi('2026-03-20');
    expect(next.tithi[0]).toMatchObject({ key: 'dwitiya', paksha: 'shukla' });
    expect(next.lunarMonth.amanta).toEqual({ key: 'chaitra', adhika: false });
    expect(next.samvat).toEqual({ vikram: 2083, shaka: 1948 });
  });

  it('Chaitra Shukla Pratipada 2026 starts Vikram Samvat 2083 / Shaka 1948', () => {
    const before = delhi('2026-03-18');
    const after = delhi('2026-03-20');
    expect(before.samvat).toEqual({ vikram: 2082, shaka: 1947 });
    expect(before.lunarMonth.amanta.key).toBe('phalguna');
    expect(after.lunarMonth.amanta.key).toBe('chaitra');
    expect(after.samvat).toEqual({ vikram: 2083, shaka: 1948 });
    expect(after.ritu).toBe('vasanta');
  });

  it('detects Adhika Jyeshtha 2026 (no sankranti between the May and June new moons)', () => {
    const adhika = delhi('2026-05-25');
    expect(adhika.lunarMonth.amanta).toEqual({ key: 'jyeshtha', adhika: true });
    const nija = delhi('2026-06-25');
    expect(nija.lunarMonth.amanta).toEqual({ key: 'jyeshtha', adhika: false });
  });

  it('detects Adhika Shravana 2023', () => {
    const p = delhi('2023-08-01');
    expect(p.lunarMonth.amanta).toEqual({ key: 'shravana', adhika: true });
  });

  // Purnimanta order around an adhika month: nija Krishna paksha → Adhika
  // (Shukla, Krishna) → nija Shukla paksha → next month. North-Indian Sawan
  // 2023 therefore ran 4 Jul – 31 Aug with Adhika Shravana from 18 Jul to
  // 16 Aug (audit CALC-1).
  const months = (date: string) => {
    const m = delhi(date).lunarMonth;
    return { amanta: m.amanta, purnimanta: m.purnimanta };
  };
  it.each([
    // date, amanta, purnimanta
    ['2023-07-10', { key: 'ashadha', adhika: false }, { key: 'shravana', adhika: false }],
    ['2023-07-18', { key: 'shravana', adhika: true }, { key: 'shravana', adhika: true }],
    ['2023-08-02', { key: 'shravana', adhika: true }, { key: 'shravana', adhika: true }],
    ['2023-08-10', { key: 'shravana', adhika: true }, { key: 'shravana', adhika: true }],
    ['2023-08-16', { key: 'shravana', adhika: true }, { key: 'shravana', adhika: true }],
    ['2023-08-17', { key: 'shravana', adhika: false }, { key: 'shravana', adhika: false }],
    // Full moon 2023-08-31 07:05 IST falls after sunrise, so 31 Aug is still Shukla Purnima.
    ['2023-08-31', { key: 'shravana', adhika: false }, { key: 'shravana', adhika: false }],
    ['2023-09-01', { key: 'shravana', adhika: false }, { key: 'bhadrapada', adhika: false }],
    ['2023-09-14', { key: 'shravana', adhika: false }, { key: 'bhadrapada', adhika: false }],
    ['2026-05-10', { key: 'vaishakha', adhika: false }, { key: 'jyeshtha', adhika: false }],
    ['2026-05-25', { key: 'jyeshtha', adhika: true }, { key: 'jyeshtha', adhika: true }],
    ['2026-06-01', { key: 'jyeshtha', adhika: true }, { key: 'jyeshtha', adhika: true }],
    ['2026-06-10', { key: 'jyeshtha', adhika: true }, { key: 'jyeshtha', adhika: true }],
    ['2026-06-15', { key: 'jyeshtha', adhika: true }, { key: 'jyeshtha', adhika: true }],
    ['2026-06-16', { key: 'jyeshtha', adhika: false }, { key: 'jyeshtha', adhika: false }],
    ['2026-07-05', { key: 'jyeshtha', adhika: false }, { key: 'ashadha', adhika: false }],
  ])('purnimanta month around adhika months, %s', (date, amanta, purnimanta) => {
    expect(months(date)).toEqual({ amanta, purnimanta });
  });

  it('Makara Sankranti 2026 falls on 14 January (Sun enters sidereal Makara)', () => {
    const p = delhi('2026-01-14');
    expect(p.sunSign.map((s) => s.key)).toEqual(['dhanu', 'makara']);
    expect(p.sunSign[1]!.start.slice(0, 10)).toBe('2026-01-14');
  });
});

describe('time-division tables', () => {
  // Boundaries for a synthetic day: sunrise 06:00, sunset 18:00, next sunrise 06:00 (UTC ms, 12 h halves)
  const H = 3_600_000;
  const base = (weekday: number): DayBoundaries => ({
    previousSunset: -12 * H,
    sunrise: 0,
    sunset: 12 * H,
    nextSunrise: 24 * H,
    weekday,
  });

  it('Choghadiya: published day and night starting names for every weekday', () => {
    const dayStart = ['udveg', 'amrit', 'rog', 'labh', 'shubh', 'char', 'kaal'];
    const nightStart = ['shubh', 'char', 'kaal', 'udveg', 'amrit', 'rog', 'labh'];
    for (let w = 0; w < 7; w++) {
      const c = choghadiya(base(w));
      expect(c[0]!.key).toBe(dayStart[w]);
      expect(c[8]!.key).toBe(nightStart[w]);
      // The 8th day period repeats the first (standard table property)
      expect(c[7]!.key).toBe(c[0]!.key);
      expect(c[15]!.key).toBe(c[8]!.key);
    }
    expect(choghadiya(base(0)).slice(0, 8).map((c) => c.key)).toEqual(['udveg', 'char', 'labh', 'amrit', 'kaal', 'shubh', 'rog', 'udveg']);
    expect(choghadiya(base(0)).slice(8).map((c) => c.key)).toEqual(['shubh', 'amrit', 'char', 'rog', 'kaal', 'labh', 'udveg', 'shubh']);
  });

  it('Rahu Kaal on a 12-hour day matches the familiar clock times (Mon 7:30–9:00 … Sun 16:30–18:00)', () => {
    const expected = [
      [16.5, 18],
      [7.5, 9],
      [15, 16.5],
      [12, 13.5],
      [13.5, 15],
      [10.5, 12],
      [9, 10.5],
    ];
    for (let w = 0; w < 7; w++) {
      const rk = dayParts(base(w)).find((p) => p.key === 'rahu-kaal')!;
      expect([rk.startMs / H + 6, rk.endMs / H + 6]).toEqual(expected[w]);
    }
  });

  it('Hora: first hora is the weekday lord and the 25th would be the next weekday lord', () => {
    const lords = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn'];
    for (let w = 0; w < 7; w++) {
      const h = horas(base(w));
      expect(h[0]!.lord).toBe(lords[w]);
      // 24 horas advance the cycle by 3: the next day's first hora lord.
      const order = ['sun', 'venus', 'mercury', 'moon', 'saturn', 'jupiter', 'mars'];
      const idx = order.indexOf(h[23]!.lord);
      expect(order[(idx + 1) % 7]).toBe(lords[(w + 1) % 7]);
    }
  });

  it('Abhijit is flagged on Wednesdays; Brahma Muhurta is 96–48 min before sunrise on a 12-hour night', () => {
    const wed = dayParts(base(3)).find((p) => p.key === 'abhijit-muhurta')!;
    expect(wed.note).toBe('not-observed-on-wednesday');
    const bm = dayParts(base(0)).find((p) => p.key === 'brahma-muhurta')!;
    expect([bm.startMs / 60_000, bm.endMs / 60_000]).toEqual([-96, -48]);
  });

  it('tithi and karana names follow the traditional cycle', () => {
    expect(tithiKey(1)).toBe('pratipada');
    expect(tithiKey(15)).toBe('purnima');
    expect(tithiKey(16)).toBe('pratipada');
    expect(tithiKey(26)).toBe('ekadashi');
    expect(tithiKey(30)).toBe('amavasya');
    expect([0, 1, 7, 8, 56, 57, 58, 59].map(karanaKey)).toEqual([
      'kimstughna',
      'bava',
      'vishti',
      'bava',
      'vishti',
      'shakuni',
      'chatushpada',
      'naga',
    ]);
  });
});

describe('polar and unusual locations', () => {
  it('Tromsø polar night: no sunrise, civil-day fallback, no time-of-day periods', () => {
    const p = computePanchang({ date: '2025-12-21', location: { latitude: 69.6492, longitude: 18.9553 }, timeZone: 'Europe/Oslo' });
    expect(p.sun.sunrise).toBeNull();
    expect(p.warnings).toEqual(['no-sunrise', 'no-sunset']);
    expect(p.periods).toEqual([]);
    expect(p.tithi.length).toBeGreaterThan(0);
  });

  it('Kathmandu (UTC+5:45) formats times with its offset', () => {
    const p = computePanchang({ date: '2026-01-15', location: { latitude: 27.7172, longitude: 85.324 }, timeZone: 'Asia/Kathmandu' });
    expect(p.sun.sunrise).toMatch(/\+05:45$/);
  });

  it('rejects unknown time zones and invalid dates', () => {
    expect(() => computePanchang({ date: '2026-01-15', location: DELHI, timeZone: 'Mars/Olympus' })).toThrow(/time zone/);
    expect(() => computePanchang({ date: '2026-02-30', location: DELHI, timeZone: IST })).toThrow(/Invalid calendar date/);
  });
});

/**
 * Polar transition days at Tromsø (audit CALC-2). Before the fix, all three
 * dates silently lost every daily period and the next sunrise, 2026-05-18
 * showed a sunset (00:27:25) earlier than its sunrise, and 2026-11-27 listed
 * the limbs from midnight, so its first tithi and nakshatra disagreed with the
 * calendar. The boundary instants are checked against USNO in
 * reference-polar-transitions.test.ts.
 */
describe('polar transition days (Tromsø)', () => {
  const TROMSO = { latitude: 69.6492, longitude: 18.9553 };
  const OSLO = 'Europe/Oslo';
  const tromso = (date: string) => computePanchang({ date, location: TROMSO, timeZone: OSLO });
  const keys = (p: Panchang) => p.periods.map((x) => x.key).sort();
  const DAY_KEYS = ['abhijit-muhurta', 'gulika-kaal', 'rahu-kaal', 'vijaya-muhurta', 'yamaganda'];

  /** Limbs start at or before sunrise and run, without gaps, to at least `end`. */
  function expectLimbsCover(p: Panchang, end: number) {
    const rise = ms(p.sun.sunrise!);
    for (const list of [p.tithi, p.nakshatra, p.yoga, p.karana, p.moonSign, p.sunSign]) {
      expect(ms(list[0]!.start)).toBeLessThanOrEqual(rise);
      expect(ms(list[0]!.end)).toBeGreaterThan(rise);
      expect(ms(list.at(-1)!.end)).toBeGreaterThanOrEqual(end);
      for (let i = 1; i < list.length; i++) expect(list[i]!.start).toBe(list[i - 1]!.end);
    }
  }

  /** The Today screen and the calendar give the same udaya tithi and nakshatra. */
  function expectAgreesWithDaySummary(p: Panchang) {
    const s = computeDaySummary(p.date, TROMSO, OSLO);
    expect(s.sunrise).toBe(p.sun.sunrise);
    expect(s.tithis[0]!.number).toBe(p.tithi[0]!.number);
    expect(s.nakshatra).toBe(p.nakshatra[0]!.key);
  }

  it('2026-01-15, first sunrise after the polar night: every period except Brahma Muhurta, and the next sunrise', () => {
    const p = tromso('2026-01-15');
    // USNO: rise 11:29, set 12:19, next rise 2026-01-16 11:13; no sunset on 01-14 (continuously below the horizon).
    expect(p.sun).toEqual({ sunrise: '2026-01-15T11:29:05+01:00', sunset: '2026-01-15T12:18:46+01:00', nextSunrise: '2026-01-16T11:13:13+01:00' });
    expect(p.warnings).toEqual(['no-previous-sunset']);
    // Thursday: Dur Muhurtam is the 6th and 12th day muhurta.
    expect(keys(p)).toEqual([...DAY_KEYS, 'dur-muhurtam', 'dur-muhurtam', 'nishita-muhurta'].sort());
    expect(p.choghadiya).toHaveLength(16);
    expect(p.hora.map((h) => h.number)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    for (const x of [...p.periods, ...p.choghadiya, ...p.hora]) {
      expect(ms(x.start)).toBeGreaterThanOrEqual(ms(p.sun.sunrise!) - 1000);
      expect(ms(x.end)).toBeLessThanOrEqual(ms(p.sun.nextSunrise!) + 1000);
    }
    expectLimbsCover(p, ms(p.sun.nextSunrise!));
    expectAgreesWithDaySummary(p);
  });

  it('2026-05-18, the midnight sun begins: no sunset is shown, only Brahma Muhurta of the short night before sunrise', () => {
    const p = tromso('2026-05-18');
    // USNO: set 00:27, rise 00:53; 05-19 continuously above the horizon.
    expect(p.sun).toEqual({ sunrise: '2026-05-18T00:52:53+02:00', sunset: null, nextSunrise: null });
    expect(p.warnings).toEqual(['no-sunset-after-sunrise']);
    expect(keys(p)).toEqual(['brahma-muhurta']);
    // 14th of 15 parts of the 25.5-minute night 00:27:25 → 00:52:53.
    expect(p.periods[0]).toMatchObject({ start: '2026-05-18T00:49:29+02:00', end: '2026-05-18T00:51:11+02:00' });
    expect(p.choghadiya).toEqual([]);
    expect(p.hora).toEqual([]);
    expectLimbsCover(p, endOfLocalDay('2026-05-18', OSLO));
    expect(p.tithi[0]).toMatchObject({ key: 'dwitiya', paksha: 'shukla' });
    expectAgreesWithDaySummary(p);
  });

  it('2026-11-27, last sunrise before the polar night: daytime periods and Brahma Muhurta, no night periods', () => {
    const p = tromso('2026-11-27');
    // USNO: rise 11:20, set 11:42; previous set 11-26 12:05; 11-28 continuously below the horizon.
    expect(p.sun).toEqual({ sunrise: '2026-11-27T11:20:20+01:00', sunset: '2026-11-27T11:42:28+01:00', nextSunrise: null });
    expect(p.warnings).toEqual(['no-next-sunrise']);
    // Friday: Dur Muhurtam is the 4th and 9th day muhurta; no Nishita Muhurta without a night.
    expect(keys(p)).toEqual(['brahma-muhurta', ...DAY_KEYS, 'dur-muhurtam', 'dur-muhurtam'].sort());
    for (const x of p.periods.filter((y) => y.key !== 'brahma-muhurta')) {
      expect(ms(x.start)).toBeGreaterThanOrEqual(ms(p.sun.sunrise!) - 1000);
      expect(ms(x.end)).toBeLessThanOrEqual(ms(p.sun.sunset!) + 1000);
    }
    expect(p.choghadiya.map((c) => c.part)).toEqual(Array(8).fill('day'));
    expect(p.hora.map((h) => h.number)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    // Reckoned from sunrise: Krishna Chaturthi in Punarvasu (from midnight it was Tritiya in Ardra).
    expect(p.tithi[0]).toMatchObject({ number: 19, key: 'chaturthi', paksha: 'krishna' });
    expect(p.nakshatra[0]!.key).toBe('punarvasu');
    expectLimbsCover(p, endOfLocalDay('2026-11-27', OSLO));
    expectAgreesWithDaySummary(p);
  });

  it('around every 2026 transition: boundaries in order, warnings match the missing ones, periods inside their day or night', () => {
    const starts = ['2026-01-11', '2026-05-14', '2026-07-22', '2026-11-23'];
    for (const start of starts) {
      for (let i = 0; i < 9; i++) {
        const p = tromso(addDays(start, i));
        const { sunrise, sunset, nextSunrise } = p.sun;
        const label = `${p.date} ${JSON.stringify(p.sun)} ${p.warnings.join(',')}`;
        if (sunrise === null) {
          expect(p.warnings[0], label).toBe('no-sunrise');
          expect(p.periods, label).toEqual([]);
          continue;
        }
        expect(p.warnings.includes('no-sunset-after-sunrise'), label).toBe(sunset === null);
        expect(p.warnings.includes('no-next-sunrise'), label).toBe(sunset !== null && nextSunrise === null);
        expect(p.warnings.includes('no-previous-sunset'), label).toBe(!p.periods.some((x) => x.key === 'brahma-muhurta'));
        if (sunset !== null) expect(ms(sunset), label).toBeGreaterThan(ms(sunrise));
        if (nextSunrise !== null) expect(ms(nextSunrise), label).toBeGreaterThan(ms(sunset!));
        for (const x of p.periods) {
          expect(ms(x.end), `${label} ${x.key}`).toBeGreaterThan(ms(x.start));
          if (x.key === 'brahma-muhurta') expect(ms(x.end), label).toBeLessThanOrEqual(ms(sunrise));
          else expect(ms(x.start), `${label} ${x.key}`).toBeGreaterThanOrEqual(ms(sunrise) - 1000);
        }
        expect(p.choghadiya.length, label).toBe(sunset === null ? 0 : nextSunrise === null ? 8 : 16);
        expect(p.hora.length, label).toBe(sunset === null ? 0 : nextSunrise === null ? 12 : 24);
        expectAgreesWithDaySummary(p);
      }
    }
  }, 60_000);
});

/**
 * Consecutive dates at polar places leave no gap (review of the CALC-2 fix).
 * A date without a sunrise used to stop at local midnight while the next date
 * started at its sunrise, so the hours between were on neither date: at
 * Utqiagvik the Vishti (Bhadra) karana of 2026-01-22, 00:11–11:58, was listed
 * nowhere. The boundary instants at these places are checked against USNO in
 * reference-polar-transitions.test.ts.
 */
describe('consecutive dates at polar places', () => {
  const PLACES = [
    { id: 'tromso', location: { latitude: 69.6492, longitude: 18.9553 }, timeZone: 'Europe/Oslo' },
    { id: 'vardo', location: { latitude: 70.3705, longitude: 31.1107 }, timeZone: 'Europe/Oslo' },
    { id: 'utqiagvik', location: { latitude: 71.2906, longitude: -156.7886 }, timeZone: 'America/Anchorage' },
  ];
  const LIMBS = ['tithi', 'nakshatra', 'yoga', 'karana', 'moonSign', 'sunSign'] as const;
  const boundsOf = (place: (typeof PLACES)[number], date: string) => hinduDayBounds(date, place.timeZone, place.location);

  it('every 2026 date: the span reaches the next date’s start, and a next sunrise on the next date is that date’s sunrise', () => {
    for (const place of PLACES) {
      let prev = boundsOf(place, '2026-01-01');
      for (let i = 1; i <= 365; i++) {
        const date = addDays('2026-01-01', i);
        const b = boundsOf(place, date);
        const label = `${place.id} ${addDays(date, -1)} → ${date}`;
        expect(prev.end, label).toBeGreaterThanOrEqual(b.start);
        expect(b.start, label).toBe(b.sunrise ?? startOfLocalDay(date, place.timeZone));
        if (prev.nextSunrise !== null && localDateOf(prev.nextSunrise, place.timeZone) === date) {
          expect(prev.nextSunrise, label).toBe(b.sunrise);
          expect(prev.end, label).toBe(b.start);
        }
        prev = b;
      }
    }
  });

  it('across every 2026 transition, each limb list runs on into the next date’s', () => {
    let pairs = 0;
    for (const place of PLACES) {
      for (let i = 0; i < 365; i++) {
        const date = addDays('2026-01-01', i);
        const a = boundsOf(place, date);
        const b = boundsOf(place, addDays(date, 1));
        // Transitions only: skip ordinary days and runs of identical polar days.
        if (a.warnings.join() === b.warnings.join() && (a.warnings.length === 0 || a.warnings.includes('no-sunrise'))) continue;
        pairs++;
        const p = computePanchang({ date, location: place.location, timeZone: place.timeZone });
        const q = computePanchang({ date: addDays(date, 1), location: place.location, timeZone: place.timeZone });
        for (const limb of LIMBS) {
          const label = `${place.id} ${date} ${limb}`;
          expect(ms(p[limb].at(-1)!.end), label).toBeGreaterThanOrEqual(ms(q[limb][0]!.start));
        }
      }
    }
    // Seven pairs at each place in 2026: around the end of the polar night, the
    // start and the end of the midnight sun, and the start of the polar night.
    expect(pairs).toBe(21);
  }, 60_000);

  it('Utqiagvik 2026-01-21 (no sunrise) lists the hours before the first sunrise of 01-22, including Vishti', () => {
    const place = PLACES[2]!;
    const jan21 = computePanchang({ date: '2026-01-21', location: place.location, timeZone: place.timeZone });
    const jan22 = computePanchang({ date: '2026-01-22', location: place.location, timeZone: place.timeZone });
    expect(jan21.warnings).toEqual(['no-sunrise', 'no-sunset']);
    // USNO: 01-21 continuously below the horizon; 01-22 rise 13:24.
    expect(jan22.sun.sunrise).toBe('2026-01-22T13:23:48-09:00');
    expect(jan22.warnings).toEqual(['no-previous-sunset']);
    expect(jan21.karana.map((k) => k.key)).toEqual(['taitila', 'gara', 'vanija', 'vishti', 'bava']);
    expect(jan21.karana[3]).toMatchObject({ key: 'vishti', start: '2026-01-22T00:11:07-09:00', end: '2026-01-22T11:58:47-09:00' });
    // 01-22 is reckoned from its sunrise: its first karana is the one in force then.
    expect(jan22.karana[0]).toMatchObject({ key: 'bava', start: '2026-01-22T11:58:47-09:00' });
    expect(ms(jan22.karana[0]!.start)).toBeLessThanOrEqual(ms(jan22.sun.sunrise!));
    expect(ms(jan22.karana[0]!.end)).toBeGreaterThan(ms(jan22.sun.sunrise!));
  });
});
