import { describe, expect, it } from 'vitest';
import { nextSunSiderealCrossing } from '../src/lunar';
import { hinduDayBounds } from '../src/panchang/dayBoundaries';
import { computeDaySummary } from '../src/panchang/daySummary';
import { computePanchang, type Panchang } from '../src/panchang/panchang';
import { choghadiya, horas, dayParts, type DayBoundaries } from '../src/panchang/periods';
import { DUR_MUHURTAM, GULIKA_PART, karanaKey, tithiKey, YAMAGANDA_PART } from '../src/panchang/tables';
import { addDays, endOfLocalDay, localDateOf, startOfLocalDay } from '../src/time';
import {
  CHOGHADIYA_DAY_START,
  CHOGHADIYA_NIGHT_START,
  clockRange,
  DUR_MUHURTAM_12H,
  GULIKA_12H,
  KSHAYA_1982_83,
  KSHAYA_PRATIPADA_2026,
  kshayaPratipadaFacts,
  MUHURTAS_12H,
  PURNIMANTA_AROUND_ADHIKA,
  syntheticDay,
  YAMAGANDA_12H,
} from './helpers/pinned';
import { loadFixture, type UsnoSeasonsFixture } from './helpers/reference';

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
    // True Lahiri ayanamsa at Delhi sunrise (07:14:58 IST = 01:44:58 UTC):
    // mean 24°13′14.90″ (IAE anchor + IAU 2006 precession, see
    // ayanamsa.test.ts) plus nutation in longitude +6.26″ = 24°13′21.16″.
    // Tolerance 1″ (was a 3′ band before audit CALC-6).
    expect(Math.abs(p.method.ayanamsa.degrees - (24 + 13 / 60 + 21.16 / 3600)) * 3600).toBeLessThan(1);
    expect(p.method.ayanamsa.dms).toBe('24°13′21.16″');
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
    // Sunrise 07:14:58 agrees with USNO (07:15, rounded to the minute); the
    // screens show 07:14 because displayed times drop the seconds
    // (docs/ACCURACY.md). The new moon ending the month agrees with USNO
    // (Jan 19 01:22 IST, rounded; engine 01:21:55).
    expect(p.sun.sunrise).toBe('2026-01-15T07:14:58+05:30');
    expect(p.sun.sunrise!.slice(11, 16)).toBe('07:14');
    expect(p.lunarMonth.newMoonEnd.slice(0, 16)).toBe('2026-01-19T01:21');
  });

  // Audit CALC-9. Published calendars are said to mark 19 Mar 2026 as the New
  // Year (Gudi Padwa / Ugadi); that is an observance rule for a kshaya
  // Pratipada and is not applied. This pins the documented "at sunrise" rule.
  it('2026-03-19 Delhi: Chaitra Shukla Pratipada is kshaya, so month and samvat change at the next sunrise', () => {
    const p = delhi('2026-03-19');
    const next = delhi('2026-03-20');
    // Amavasya at sunrise (06:26); Pratipada begins at the new moon, USNO 2026-03-19 01:23 UT = 06:53 IST
    // (usno-moon-phases.json), and ends before the next sunrise. The month stays Phalguna and the
    // year VS 2082 / Shaka 1947; the next day is Chaitra Shukla Dwitiya, VS 2083 / Shaka 1948.
    // Expected values are shared with the calculation verification register (helpers/pinned.ts).
    expect(kshayaPratipadaFacts(p, next)).toEqual(KSHAYA_PRATIPADA_2026);
    expect(p.method.samvat).toMatch(/taken at sunrise/);
    expect(p.method.samvat).toMatch(/kshaya/);
    expect(p.method.lunarMonth).toMatch(/^The month in force at sunrise/);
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
  it.each(PURNIMANTA_AROUND_ADHIKA.map((e) => [e.date, e.amanta, e.purnimanta] as const))('purnimanta month around adhika months, %s', (date, amanta, purnimanta) => {
    expect(months(date)).toEqual({ amanta, purnimanta });
  });

  describe('kshaya month 1982–83 (engine-pinned, not checked against a printed almanac)', () => {
    it('the month of 14 Jan – 13 Feb 1983 holds both the Makara and Kumbha sankrantis', () => {
      const p = delhi('1983-01-20');
      expect(p.lunarMonth.newMoonStart.slice(0, 16)).toBe('1983-01-14T10:37');
      expect(p.lunarMonth.newMoonEnd.slice(0, 16)).toBe('1983-02-13T06:01');
      const start = Date.parse(p.lunarMonth.newMoonStart);
      const end = Date.parse(p.lunarMonth.newMoonEnd);
      const makara = nextSunSiderealCrossing(270, start);
      const kumbha = nextSunSiderealCrossing(300, makara + 86_400_000);
      expect(new Date(makara).toISOString().slice(0, 16)).toBe('1983-01-14T08:50');
      expect(new Date(kumbha).toISOString().slice(0, 16)).toBe('1983-02-12T21:50');
      expect(kumbha).toBeLessThan(end);
    });

    it.each(KSHAYA_1982_83.map((e) => [e.date, e] as const))('%s', (date, e) => {
      const m = delhi(date).lunarMonth;
      expect({ amanta: m.amanta, purnimanta: m.purnimanta, kshaya: m.kshaya }).toEqual({
        amanta: e.amanta,
        purnimanta: e.purnimanta,
        kshaya: e.kshaya,
      });
    });
  });

  it('Makara Sankranti 2026 falls on 14 January (Sun enters sidereal Makara)', () => {
    const p = delhi('2026-01-14');
    expect(p.sunSign.map((s) => s.key)).toEqual(['dhanu', 'makara']);
    expect(p.sunSign[1]!.start.slice(0, 10)).toBe('2026-01-14');
  });

  // Audit CALC-13. The date on which each ayana turns is the first date whose
  // sunrise follows the turning instant. Tropical: the USNO solstice instants
  // (fixture, rounded to the minute). Sidereal: the Sun entering sidereal
  // Makara or Karka, already checked against the sun-sign spans above.
  const firstSunriseDateAfter = (instant: number): string => {
    const date = localDateOf(instant, IST);
    return instant <= ms(delhi(date).sun.sunrise!) ? date : addDays(date, 1);
  };

  it('tropical ayana turns at the first sunrise after each USNO solstice (2025–2027)', () => {
    const fixture = loadFixture<UsnoSeasonsFixture>('usno-seasons.json');
    const solstices = fixture.years.flatMap((y) => y.data.filter((e) => e.phenom === 'Solstice'));
    expect(solstices).toHaveLength(6);
    for (const e of solstices) {
      const [h, m] = e.time.split(':').map(Number);
      const instant = Date.UTC(e.year, e.month - 1, e.day, h!, m!);
      const first = firstSunriseDateAfter(instant);
      const turnsTo = e.month === 12 ? 'uttarayana' : 'dakshinayana';
      expect([first, delhi(addDays(first, -1)).ayana]).not.toEqual([first, turnsTo]);
      expect([first, delhi(first).ayana]).toEqual([first, turnsTo]);
    }
  });

  it('sidereal ayana turns at the first sunrise after Makara and Karka Sankranti', () => {
    const from = Date.parse('2025-06-01T00:00:00Z');
    const turns: Array<[number, 'uttarayana' | 'dakshinayana']> = [
      [90, 'dakshinayana'],
      [270, 'uttarayana'],
      [90, 'dakshinayana'],
    ];
    let after = from;
    const seen: string[] = [];
    for (const [target, turnsTo] of turns) {
      const crossing = nextSunSiderealCrossing(target, after);
      after = crossing + 86_400_000;
      const first = firstSunriseDateAfter(crossing);
      seen.push(first);
      expect([first, delhi(addDays(first, -1)).ayanaSidereal]).not.toEqual([first, turnsTo]);
      expect([first, delhi(first).ayanaSidereal]).toEqual([first, turnsTo]);
    }
    // Makara Sankranti 2026 is on 01-14 after sunrise, so Uttarayana (sidereal) shows from 01-15.
    expect(seen[1]).toBe('2026-01-15');
  });

  it('the two ayanas differ only between a solstice and the matching sankranti', () => {
    const cases: Array<[string, string, string]> = [
      ['2025-12-10', 'dakshinayana', 'dakshinayana'],
      ['2026-01-01', 'uttarayana', 'dakshinayana'],
      ['2026-01-20', 'uttarayana', 'uttarayana'],
      ['2026-07-01', 'dakshinayana', 'uttarayana'],
      ['2026-07-25', 'dakshinayana', 'dakshinayana'],
    ];
    for (const [date, tropical, sidereal] of cases) {
      const p = delhi(date);
      expect([date, p.ayana, p.ayanaSidereal]).toEqual([date, tropical, sidereal]);
    }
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
    const dayStart = CHOGHADIYA_DAY_START;
    const nightStart = CHOGHADIYA_NIGHT_START;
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

  it('clockRange comparisons are exact: an instant off a whole minute shows its seconds', () => {
    // The table tests below compare through clockRange; a period 29 s off must not read as 12:00–13:30.
    expect(clockRange({ startMs: 6 * H, endMs: 7.5 * H })).toBe('12:00–13:30');
    expect(clockRange({ startMs: 6 * H + 29_000, endMs: 7.5 * H - 29_000 })).toBe('12:00:29.000–13:29:31.000');
    expect(clockRange({ startMs: 6 * H + 1, endMs: 7.5 * H })).toBe('12:00:00.001–13:30');
    expect(clockRange({ startMs: -H, endMs: 18 * H })).toBe('05:00–00:00');
  });

  it('Yamaganda on a 12-hour day matches the familiar clock times (Sun 12:00–13:30 … Sat 13:30–15:00)', () => {
    expect(YAMAGANDA_PART).toEqual([5, 4, 3, 2, 1, 7, 6]);
    for (let w = 0; w < 7; w++) {
      const yg = dayParts(syntheticDay(w)).filter((p) => p.key === 'yamaganda');
      expect(yg.map(clockRange), `weekday ${w}`).toEqual([YAMAGANDA_12H[w]]);
    }
  });

  it('Gulika Kaal on a 12-hour day matches the familiar clock times (Sun 15:00–16:30 … Sat 06:00–07:30)', () => {
    expect(GULIKA_PART).toEqual([7, 6, 5, 4, 3, 2, 1]);
    for (let w = 0; w < 7; w++) {
      const gk = dayParts(syntheticDay(w)).filter((p) => p.key === 'gulika-kaal');
      expect(gk.map(clockRange), `weekday ${w}`).toEqual([GULIKA_12H[w]]);
    }
  });

  it('Dur Muhurtam on a 12-hour day: 48-minute muhurtas from the weekday table (Sun 16:24–17:12 … Sat 06:00–07:36)', () => {
    expect(DUR_MUHURTAM.map((list) => list.map((d) => `${d.part} ${d.muhurta}`))).toEqual([
      ['day 14'],
      ['day 9', 'day 12'],
      ['day 4', 'night 7'],
      ['day 8'],
      ['day 6', 'day 12'],
      ['day 4', 'day 9'],
      ['day 1', 'day 2'],
    ]);
    for (let w = 0; w < 7; w++) {
      const dm = dayParts(syntheticDay(w)).filter((p) => p.key === 'dur-muhurtam');
      expect(dm.map(clockRange), `weekday ${w}`).toEqual(DUR_MUHURTAM_12H[w]);
      for (const p of dm) expect(p.quality).toBe('inauspicious');
    }
  });

  it('Abhijit, Vijaya, Nishita and Brahma muhurtas on a 12-hour day (11:36, 14:00, 23:36, 04:24; 48 min each)', () => {
    for (let w = 0; w < 7; w++) {
      const parts = dayParts(syntheticDay(w));
      for (const [key, range] of Object.entries(MUHURTAS_12H)) {
        expect(parts.filter((p) => p.key === key).map(clockRange), `${key} weekday ${w}`).toEqual([range]);
      }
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
    expect(s.nearBoundary).toEqual(p.nearBoundary);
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
