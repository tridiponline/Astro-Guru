import { describe, expect, it } from 'vitest';
import { nextSunSiderealCrossing } from '../src/lunar';
import { computePanchang, type Panchang } from '../src/panchang/panchang';
import { choghadiya, horas, dayParts, type DayBoundaries } from '../src/panchang/periods';
import { DUR_MUHURTAM, GULIKA_PART, karanaKey, tithiKey, YAMAGANDA_PART } from '../src/panchang/tables';
import {
  CHOGHADIYA_DAY_START,
  CHOGHADIYA_NIGHT_START,
  clockRange,
  DUR_MUHURTAM_12H,
  GULIKA_12H,
  KSHAYA_1982_83,
  MUHURTAS_12H,
  PURNIMANTA_AROUND_ADHIKA,
  syntheticDay,
  YAMAGANDA_12H,
} from './helpers/pinned';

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
    expect(p.warnings).toContain('no-sunrise');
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
