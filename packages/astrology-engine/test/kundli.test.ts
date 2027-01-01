import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  computeKundli,
  isLocalMeanTime,
  meanNodeLongitude,
  navamsaSign,
  siderealLongitude,
  trueNodeLongitude,
  tropicalAscendant,
  vimshottariDasha,
  VIMSHOTTARI_YEARS,
  type Planet,
} from '../src';
import { angleDiff } from '../src/math';
import {
  classicalNavamsaSign,
  HISTORICAL_LOCAL_TIME_CASES,
  historicalLocalTimeMismatches,
  KUNDLI_BASE,
  navamsaCaseCheck,
  NAVAMSA_SENSITIVITY,
  navamsaWarningScan,
} from './helpers/pinned';
import {
  ASCENDANT_SAMPLE,
  ascendantOnHorizon,
  meanNodeVsMeeus,
  osculatingNodeVsHorizons,
  polarAscendantCheck,
  textbookAscendant,
  TOLERANCE,
  TROMSO_ASCENDANT,
  tromsoAscendantExample,
} from './helpers/verification';

const YEAR_MS = 365.25 * 86_400_000;

describe('lunar nodes (ENG-04)', () => {
  it('osculating node matches JPL Horizons (DE441) on the J2000 ecliptic, 1900–2050', () => {
    const s = osculatingNodeVsHorizons();
    expect(s.count).toBe(30);
    // Tolerance 15″: measured maximum 10.4″ (docs/ACCURACY.md).
    expect(s.maxAbs, s.worst).toBeLessThan(TOLERANCE.osculatingNodeArcsec);
  });

  it('mean node matches Meeus, Astronomical Algorithms, Example 22.a (1987-04-10 0h TD: Ω = 11.2531°)', () => {
    const { actualDeg } = meanNodeVsMeeus(); // nutation removed; TD − UT ≈ 55.2 s in 1987
    expect(Math.abs(actualDeg - 11.2531)).toBeLessThan(TOLERANCE.meanNodeDeg);
  });

  it('true node stays within 2° of the mean node (largest periodic term ≈ 1.5°)', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: Date.UTC(1900, 0, 1), max: Date.UTC(2100, 0, 1) }), (ms) => {
        expect(Math.abs(angleDiff(trueNodeLongitude(ms), meanNodeLongitude(ms)))).toBeLessThan(2);
      }),
      { numRuns: 300 },
    );
  });
});

describe('ascendant and midheaven (ENG-08)', () => {
  // The horizon transform, the textbook formula and the sample ranges are
  // shared with the calculation verification register (helpers/verification.ts).
  const S = ASCENDANT_SAMPLE;
  const instant = fc.integer({ min: S.fromMs, max: S.toMs });
  /**
   * Uniform in [min, max] at 1e-6° steps. fc.double picks uniformly among
   * representable doubles, so a range around 0 would mostly give tiny values
   * and hardly ever reach the polar circles.
   */
  const degrees = (min: number, max: number) => fc.integer({ min: min * 1e6, max: max * 1e6 }).map((v) => v / 1e6);
  const longitude = degrees(-180, 180);

  it('the ascendant is on the eastern horizon and the midheaven on the meridian, up to ±85° latitude', async () => {
    let polar = 0;
    await fc.assert(
      fc.property(instant, degrees(-S.maxLatitude, S.maxLatitude), longitude, (ms, lat, lon) => {
        if (Math.abs(lat) > S.polarCircle) polar++;
        const h = ascendantOnHorizon(ms, lat, lon);
        expect(Math.abs(h.altitude)).toBeLessThan(TOLERANCE.ascendantHorizon);
        expect(h.azimuth).toBeGreaterThan(0);
        expect(h.azimuth).toBeLessThan(180);
        expect(h.mcSinAzimuth).toBeLessThan(TOLERANCE.ascendantHorizon);
      }),
      { numRuns: S.runs },
    );
    expect(polar).toBeGreaterThan(S.minPolarRuns); // about 22% of runs are inside a polar circle
  });

  it('inside the polar circles, replaces the setting point the textbook formula can give with the rising one (CALC-4)', async () => {
    // Only latitudes beyond 67° (polar circle ≈ 66.56°), where the textbook formula
    // returns the western point at about 6% (67°) to 44% (85°) of instants.
    const [lo, hi] = S.polarLatitude;
    const polar = fc.oneof(degrees(lo, hi), degrees(-hi, -lo));
    let swapped = 0;
    await fc.assert(
      fc.property(instant, polar, longitude, (ms, lat, lon) => {
        const c = polarAscendantCheck(ms, lat, lon);
        if (c.swapped) swapped++;
        // The textbook value, or the opposite point where that value is west of the meridian.
        expect(c.deviationDeg).toBeLessThan(TOLERANCE.ascendantSwapDeg);
        expect(Math.abs(c.altitude)).toBeLessThan(TOLERANCE.ascendantHorizon);
        expect(c.azimuth).toBeGreaterThan(0);
        expect(c.azimuth).toBeLessThan(180);
      }),
      { numRuns: S.polarRuns },
    );
    expect(swapped).toBeGreaterThan(S.minSwaps); // the swap was actually exercised
  });

  it('Tromsø (69.65° N), 2026-01-01T08:44:24Z: the audit’s western-horizon example now rises in the east', () => {
    // Audit CALC-4 example: the textbook formula gives 237.76° at azimuth 194.66° (setting).
    const x = tromsoAscendantExample();
    expect(x.textbookDeg).toBeCloseTo(TROMSO_ASCENDANT.textbookDeg, 2);
    expect(x.textbookAzimuth).toBeCloseTo(TROMSO_ASCENDANT.textbookAzimuth, 1);
    expect(x.ascendantDeg).toBeCloseTo(TROMSO_ASCENDANT.ascendantDeg, 2);
    expect(x.azimuth).toBeCloseTo(TROMSO_ASCENDANT.azimuth, 1);
    expect(Math.abs(x.altitude)).toBeLessThan(TOLERANCE.ascendantHorizon);
  });

  it('outside the polar circles the textbook formula is unchanged', async () => {
    await fc.assert(
      fc.property(instant, degrees(-66, 66), longitude, (ms, lat, lon) => {
        expect(tropicalAscendant(ms, lat, lon)).toBe(textbookAscendant(ms, lat, lon));
      }),
      { numRuns: 300 },
    );
  });
});

describe('navamsa (D9)', () => {
  /** Brihat Parashara Hora Shastra: movable signs count from themselves, fixed from the 9th, dual from the 5th. */
  const classical = classicalNavamsaSign;

  it('the continuous formula agrees with the classical rule for all 108 padas', () => {
    for (let i = 0; i < 108; i++) {
      for (const offset of [0.001, 1.5, 3.33]) {
        const lon = i * (10 / 3) + offset;
        expect(navamsaSign(lon), `${lon}`).toBe(classical(lon));
      }
    }
    expect(navamsaSign(0)).toBe('mesha');
    expect(navamsaSign(30)).toBe('makara'); // Taurus (fixed) starts from the 9th, Capricorn
    expect(navamsaSign(60)).toBe('tula'); // Gemini (dual) starts from the 5th, Libra
  });
});

describe('Vimshottari dasha', () => {
  const birth = Date.UTC(2000, 0, 1, 6, 30);

  it('the first period comes from the Moon’s nakshatra, with the unused share as balance', () => {
    expect(vimshottariDasha(0, birth, 'UTC').mahadashas[0]!.lord).toBe('ketu');
    expect(vimshottariDasha(0, birth, 'UTC').balanceYears).toBeCloseTo(7, 10);
    const rohiniMiddle = vimshottariDasha(40 + 20 / 3, birth, 'UTC');
    expect(rohiniMiddle.moonNakshatra).toBe('rohini');
    expect(rohiniMiddle.mahadashas.map((m) => m.lord)).toEqual(['moon', 'mars', 'rahu', 'jupiter', 'saturn', 'mercury', 'ketu', 'venus', 'sun']);
    expect(rohiniMiddle.balanceYears).toBeCloseTo(5, 10);
  });

  it('periods are contiguous, sum to 120 years and contain their antardashas', async () => {
    await fc.assert(
      fc.property(fc.double({ min: 0, max: 359.999, noNaN: true }), (moon) => {
        const d = vimshottariDasha(moon, birth, 'Asia/Kolkata');
        expect(d.mahadashas.reduce((s, m) => s + m.years, 0)).toBe(120);
        const first = d.mahadashas[0]!;
        expect(Date.parse(first.start)).toBeCloseTo(birth - d.elapsedFraction * first.years * YEAR_MS, -4);
        d.mahadashas.forEach((m, i) => {
          if (i > 0) expect(m.start).toBe(d.mahadashas[i - 1]!.end);
          const subs = m.antardashas!;
          expect(subs[0]!.lord).toBe(m.lord);
          expect(subs[0]!.start).toBe(m.start);
          expect(Math.abs(Date.parse(subs.at(-1)!.end) - Date.parse(m.end))).toBeLessThanOrEqual(1000);
          expect(subs.reduce((s, x) => s + x.years, 0)).toBeCloseTo(m.years, 9);
        });
      }),
      { numRuns: 200 },
    );
  });

  it('names the year length it used', () => {
    const savana = vimshottariDasha(0, birth, 'UTC', 'savana');
    const span = Date.parse(savana.mahadashas.at(-1)!.end) - Date.parse(savana.mahadashas[0]!.start);
    expect(Math.round(span / 86_400_000)).toBe(120 * 360);
    expect(VIMSHOTTARI_YEARS.venus).toBe(20);
  });
});

describe('computeKundli', () => {
  const base = KUNDLI_BASE; // New Delhi, 2000-01-01 12:00 IST

  it('places every graha in exactly one whole-sign house and agrees with the verified positions', () => {
    const k = computeKundli(base);
    const ms = Date.parse(k.birth.utc);
    expect(k.birth.utcOffsetMinutes).toBe(330);
    expect(k.birth.utc).toBe('2000-01-01T06:30:00Z');
    expect(k.houses).toHaveLength(12);
    expect(k.houses![0]!.rashi).toBe(k.ascendant!.rashi);
    expect(k.houses!.flatMap((h) => h.grahas).sort()).toEqual([...k.grahas.map((g) => g.graha)].sort());
    for (const g of k.grahas) {
      expect(k.houses![g.house! - 1]!.grahas).toContain(g.graha);
      if (g.graha !== 'rahu' && g.graha !== 'ketu') {
        expect(Math.abs(angleDiff(g.longitude, siderealLongitude(g.graha as Planet, ms)))).toBeLessThan(1e-9);
      }
    }
    const rahu = k.grahas.find((g) => g.graha === 'rahu')!;
    const ketu = k.grahas.find((g) => g.graha === 'ketu')!;
    expect(Math.abs(angleDiff(ketu.longitude, rahu.longitude + 180))).toBeLessThan(1e-9);
    expect(rahu.retrograde).toBe(true); // the mean node always regresses
    expect(k.grahas.find((g) => g.graha === 'sun')!.retrograde).toBe(false);
    expect(k.navamsa.houses![0]!.rashi).toBe(k.ascendant!.navamsa);
    expect(k.dasha!.moonNakshatra).toBe(k.grahas.find((g) => g.graha === 'moon')!.nakshatra);
    expect(k.method).toMatchObject({ houses: 'whole-sign', nodes: 'mean', dasha: { system: 'vimshottari', year: 'julian', yearDays: 365.25 } });
    // Ascendant Meena 13°11′21″ is 8′39″ short of the navamsa boundary at 13°20′:
    // the D9 lagna is Tula at 12:00 and Vrishchika from 12:01 (see the navamsa tests below).
    expect(k.warnings).toEqual(['navamsa-ascendant-sensitive']);
  });

  it('without a birth time, leaves out what depends on it and shows the Moon’s range for the day', () => {
    const k = computeKundli({ ...base, time: null });
    expect(k.ascendant).toBeNull();
    expect(k.houses).toBeNull();
    expect(k.dasha).toBeNull();
    expect(k.grahas.every((g) => g.house === null)).toBe(true);
    expect(k.warnings).toContain('birth-time-unknown');
    expect(k.moonDayRange!.nakshatras).toContain(k.grahas.find((g) => g.graha === 'moon')!.nakshatra);
    expect(k.moonDayRange!.nakshatras.length).toBeGreaterThanOrEqual(1);
    expect(k.moonDayRange!.nakshatras.length).toBeLessThanOrEqual(3);
    // The Moon chart (Chandra lagna) needs no birth time.
    expect(k.chandra.houses[0]!.rashi).toBe(k.grahas.find((g) => g.graha === 'moon')!.rashi);
    expect(k.chandra.houses[0]!.grahas).toContain('moon');
  });

  it('flags a birth time a few minutes from an ascendant sign change', () => {
    const at = (t: string) => computeKundli({ ...base, time: t });
    let prev = at('00:00');
    let change: string | null = null;
    for (let m = 1; m < 24 * 60 && !change; m++) {
      const t = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const k = at(t);
      if (k.ascendant!.rashi !== prev.ascendant!.rashi) change = t;
      prev = k;
    }
    const [h, mm] = change!.split(':').map(Number) as [number, number];
    const before = h * 60 + mm - 5;
    const near = at(`${String(Math.floor(before / 60)).padStart(2, '0')}:${String(before % 60).padStart(2, '0')}`);
    expect(near.warnings).toContain('ascendant-sign-sensitive');
  });

  it('flags local times skipped or repeated by daylight-saving changes', () => {
    const ny = { ...base, timeZone: 'America/New_York', location: { latitude: 40.7128, longitude: -74.006 } };
    expect(computeKundli({ ...ny, date: '2026-03-08', time: '02:30' }).warnings).toContain('nonexistent-local-time');
    const repeated = computeKundli({ ...ny, date: '2026-11-01', time: '01:30' });
    expect(repeated.warnings).toContain('ambiguous-local-time');
    expect(repeated.birth.utc).toBe('2026-11-01T05:30:00Z'); // the earlier occurrence, 01:30 EDT
    expect(computeKundli({ ...ny, date: '2026-03-08', time: '02:30' }).birth.utc).toBe('2026-03-08T07:30:00Z'); // read on EST
    // No daylight-saving warning on an ordinary summer night (its D9 lagna is Vrishabha
    // at 01:30 and Mithuna at 01:33, hence the navamsa warning).
    expect(computeKundli({ ...ny, date: '2026-07-01', time: '01:30' }).warnings).toEqual(['navamsa-ascendant-sensitive']);
    // Southern hemisphere: Sydney's clocks go back from 03:00 AEDT to 02:00 AEST on 5 April 2026.
    const sydney = computeKundli({ ...base, timeZone: 'Australia/Sydney', location: { latitude: -33.8688, longitude: 151.2093 }, date: '2026-04-05', time: '02:30' });
    expect(sydney.warnings).toContain('ambiguous-local-time');
    expect(sydney.birth.utc).toBe('2026-04-04T15:30:00Z');
  });

  it('uses historical offsets from the time-zone database (India +06:30 war time, 1943)', () => {
    expect(computeKundli({ ...base, date: '1943-06-01' }).birth.utcOffsetMinutes).toBe(390);
  });

  describe('navamsa (D9) ascendant sensitivity (CALC-12)', () => {
    const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const d9At = (m: number) => computeKundli({ ...base, time: hm(m) }).navamsa.ascendant;

    // The pinned cases and the minute-by-minute scan are shared with the
    // calculation verification register (helpers/pinned.ts).
    it('flags a birth time whose D9 lagna changes within 5 minutes', () => {
      // Delhi 2000-01-01 12:00 IST: ascendant Meena 13°11′21″; the navamsa boundary at
      // Meena 13°20′ is crossed before 12:01 (BPHS: Meena, a dual sign, counts from the
      // 5th sign, so its 4th and 5th navamsas are Tula and Vrishchika). The D1 sign stays
      // Meena for ±10 minutes, so 'ascendant-sign-sensitive' is not raised.
      const c = navamsaCaseCheck('flagged');
      expect(c.mismatches).toEqual([]);
      expect(c.warnings).toEqual(['navamsa-ascendant-sensitive']);
    });

    it('does not flag a birth time whose D9 lagna holds for 5 minutes either side', () => {
      // Delhi 2000-01-01 00:07 IST: ascendant Kanya 11°36′45″, in Kanya's navamsa
      // 10°–13°20′ (Mesha); Kanya rises slowly here (about 13′ a minute), so the
      // ascendant stays inside that navamsa from 00:02 to 00:12.
      const c = navamsaCaseCheck('steady');
      expect(Object.keys(NAVAMSA_SENSITIVITY.steady.neighbours)).toEqual(['00:02', '00:03', '00:04', '00:05', '00:06', '00:07', '00:08', '00:09', '00:10', '00:11', '00:12']);
      expect(c.mismatches).toEqual([]);
      expect(c.warnings).toEqual([]);
    });

    it('discloses an approximate birth time through birth-time-approximate, which covers the D9 lagna', () => {
      // Same chart marked approximate: the D9 lagna is Meena at 23:59 the day before,
      // Mesha from 00:00 to 00:14 and Vrishabha from 00:15, so a time off by 8 minutes
      // changes it, though no change falls within ±5 minutes. The approximate-time text
      // names the navamsa ascendant (checked in the i18n tests); the navamsa key stays
      // for the computed ±5-minute change, so its text is never false (docs/ACCURACY.md).
      const k = computeKundli({ ...base, time: '00:07', timeAccuracy: 'approximate' });
      expect(k.navamsa.ascendant).toBe('mesha');
      expect(computeKundli({ ...base, date: '1999-12-31', time: '23:59' }).navamsa.ascendant).toBe('meena');
      expect(d9At(0)).toBe('mesha');
      expect(d9At(14)).toBe('mesha');
      expect(d9At(15)).toBe('vrishabha');
      expect(k.warnings).toEqual(['birth-time-approximate']);
      // A time that is both approximate and within 5 minutes of a D9 change gets both notes.
      expect(computeKundli({ ...base, timeAccuracy: 'approximate' }).warnings).toEqual(['birth-time-approximate', 'navamsa-ascendant-sensitive']);
    });

    it('is raised exactly when the D9 lagna one to five whole minutes away differs (two hours, minute by minute)', () => {
      // 2000-01-01 23:50 to the next day's 01:50: Kanya, then Tula rising.
      const scan = navamsaWarningScan();
      expect(scan.checked).toBe(121);
      expect(scan.mismatches).toEqual([]);
      // About 15 minutes per navamsa here, so most but not all times are flagged.
      expect(scan.flagged).toBeGreaterThan(40);
      expect(scan.flagged).toBeLessThan(121);
    });
  });

  describe('historical local time (CALC-5)', () => {
    const mumbai = { latitude: 19.076, longitude: 72.8777 };

    // Cases shared with the calculation verification register (helpers/pinned.ts).
    it('flags South Asian births before 1956, when city times were still in use', () => {
      // Audit CALC-5 example: Mumbai 1950-03-10 07:30, read by the tz database as IST (+05:30),
      // while Bombay Time (about +04:51) may have been the clock in use.
      expect(computeKundli({ ...base, date: '1950-03-10', time: '07:30', location: mumbai }).birth.utcOffsetMinutes).toBe(330);
      // The audit example; every listed zone and alias on the last day before the cut-off
      // (9 cases), and not from 1 January 1956 (7); +06:30 war time in 1943 (1).
      expect(HISTORICAL_LOCAL_TIME_CASES.southAsia).toHaveLength(18);
      expect(historicalLocalTimeMismatches(HISTORICAL_LOCAL_TIME_CASES.southAsia)).toEqual([]);
    });

    it('flags any birth the time-zone database reads as local mean time, anywhere', () => {
      // tzdb: Europe/London LMT −0:01:15 until 1847-12-01; America/New_York LMT −4:56:02 until 1883-11-18.
      // London 1840 and New York 1880 are flagged, both in 1900 are not; fixed-offset zones
      // (UTC 1840) have no local mean time.
      expect(HISTORICAL_LOCAL_TIME_CASES.localMeanTime).toHaveLength(5);
      expect(historicalLocalTimeMismatches(HISTORICAL_LOCAL_TIME_CASES.localMeanTime)).toEqual([]);
    });

    it('needs a birth time: without one only time-independent results are shown', () => {
      const k = computeKundli({ ...base, date: '1950-03-10', time: null, location: mumbai });
      expect(k.warnings).toEqual(['birth-time-unknown']);
    });
  });

  describe('isLocalMeanTime', () => {
    it('recognises the tz database’s local mean times', () => {
      // Asia/Kolkata in tzdb: LMT +5:53:28 until 1854-06-28, HMT +5:53:20 until 1870,
      // Madras time +5:21:10 until 1906, then IST +5:30.
      expect(isLocalMeanTime(Date.UTC(1850, 0, 1), 'Asia/Kolkata')).toBe(true);
      expect(isLocalMeanTime(Date.UTC(1880, 0, 1), 'Asia/Kolkata')).toBe(true);
      expect(isLocalMeanTime(Date.UTC(1950, 0, 1), 'Asia/Kolkata')).toBe(false);
      // Asia/Dhaka: Howrah Mean Time +5:53:20 until October 1941.
      expect(isLocalMeanTime(Date.UTC(1940, 0, 1), 'Asia/Dhaka')).toBe(true);
      // Indian/Maldives: Malé Mean Time +4:54 (whole minutes) until 1960, then +5.
      expect(isLocalMeanTime(Date.UTC(1950, 0, 1), 'Indian/Maldives')).toBe(true);
      expect(isLocalMeanTime(Date.UTC(1970, 0, 1), 'Indian/Maldives')).toBe(false);
      for (const zone of ['UTC', 'Etc/GMT-5']) expect(isLocalMeanTime(Date.UTC(1850, 0, 1), zone), zone).toBe(false);
    });
  });

  it('rejects invalid input', () => {
    expect(() => computeKundli({ ...base, time: '25:00' })).toThrow(RangeError);
    expect(() => computeKundli({ ...base, timeZone: 'Mars/Olympus' })).toThrow(RangeError);
    expect(() => computeKundli({ ...base, date: '2000-02-30' })).toThrow(RangeError);
  });
});
