import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import * as A from 'astronomy-engine';
import {
  computeKundli,
  meanNodeLongitude,
  navamsaSign,
  nutationAndObliquity,
  RASHI_KEYS,
  siderealLongitude,
  trueNodeLongitude,
  tropicalAscendant,
  tropicalMidheaven,
  vimshottariDasha,
  VIMSHOTTARI_YEARS,
  type Planet,
} from '../src';
import { osculatingNodeJ2000 } from '../src/ephemeris';
import { angleDiff, atan2Deg, cosDeg, DEG, sinDeg } from '../src/math';
import { loadFixture } from './helpers/reference';

const DELHI = { latitude: 28.6139, longitude: 77.209 };
const YEAR_MS = 365.25 * 86_400_000;

describe('lunar nodes (ENG-04)', () => {
  it('osculating node matches JPL Horizons (DE441) on the J2000 ecliptic, 1900–2050', () => {
    const f = loadFixture<{ rows: Array<{ utc: string; nodeLongitudeDeg: number }> }>('horizons-moon-node.json');
    expect(f.rows.length).toBe(30);
    for (const r of f.rows) {
      // Tolerance 15″: measured maximum 10.4″ (docs/ACCURACY.md).
      expect(Math.abs(angleDiff(osculatingNodeJ2000(Date.parse(r.utc)), r.nodeLongitudeDeg)) * 3600, r.utc).toBeLessThan(15);
    }
  });

  it('mean node matches Meeus, Astronomical Algorithms, Example 22.a (1987-04-10 0h TD: Ω = 11.2531°)', () => {
    const ms = Date.UTC(1987, 3, 10) - 55_200; // TD − UT ≈ 55.2 s in 1987
    const withoutNutation = meanNodeLongitude(ms) - nutationAndObliquity(ms).dpsi;
    expect(Math.abs(withoutNutation - 11.2531)).toBeLessThan(0.0001);
  });

  it('true node stays within 2° of the mean node (largest periodic term ≈ 1.5°)', () => {
    fc.assert(
      fc.property(fc.integer({ min: Date.UTC(1900, 0, 1), max: Date.UTC(2100, 0, 1) }), (ms) => {
        expect(Math.abs(angleDiff(trueNodeLongitude(ms), meanNodeLongitude(ms)))).toBeLessThan(2);
      }),
      { numRuns: 300 },
    );
  });
});

describe('ascendant and midheaven (ENG-08)', () => {
  /** Altitude/azimuth of an ecliptic-of-date point via astronomy-engine's own horizon transform. */
  function horizonOf(lambda: number, ms: number, lat: number, lon: number) {
    const eps = nutationAndObliquity(ms).trueObliquity;
    const ra = (atan2Deg(sinDeg(lambda) * cosDeg(eps), cosDeg(lambda)) + 360) % 360;
    const dec = Math.asin(sinDeg(eps) * sinDeg(lambda)) / DEG;
    return A.Horizon(new Date(ms), new A.Observer(lat, lon, 0), ra / 15, dec);
  }

  it('the ascendant is on the eastern horizon and the midheaven on the meridian', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: Date.UTC(1900, 0, 1), max: Date.UTC(2100, 0, 1) }),
        fc.double({ min: -60, max: 60, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        (ms, lat, lon) => {
          const asc = horizonOf(tropicalAscendant(ms, lat, lon), ms, lat, lon);
          expect(Math.abs(asc.altitude)).toBeLessThan(1e-4);
          expect(asc.azimuth).toBeGreaterThan(0);
          expect(asc.azimuth).toBeLessThan(180);
          const mc = horizonOf(tropicalMidheaven(ms, lon), ms, lat, lon);
          expect(Math.abs(Math.sin(mc.azimuth * DEG))).toBeLessThan(1e-4);
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe('navamsa (D9)', () => {
  /** Brihat Parashara Hora Shastra: movable signs count from themselves, fixed from the 9th, dual from the 5th. */
  function classical(lon: number) {
    const sign = Math.floor(lon / 30);
    const part = Math.floor((lon % 30) / (30 / 9));
    const start = [0, 8, 4][sign % 3]!;
    return RASHI_KEYS[(sign + start + part) % 12];
  }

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

  it('periods are contiguous, sum to 120 years and contain their antardashas', () => {
    fc.assert(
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
  const base = { date: '2000-01-01', time: '12:00', timeZone: 'Asia/Kolkata', location: DELHI };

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
    expect(k.warnings).toEqual([]);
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
    expect(computeKundli({ ...ny, date: '2026-07-01', time: '01:30' }).warnings).toEqual([]);
    // Southern hemisphere: Sydney's clocks go back from 03:00 AEDT to 02:00 AEST on 5 April 2026.
    const sydney = computeKundli({ ...base, timeZone: 'Australia/Sydney', location: { latitude: -33.8688, longitude: 151.2093 }, date: '2026-04-05', time: '02:30' });
    expect(sydney.warnings).toContain('ambiguous-local-time');
    expect(sydney.birth.utc).toBe('2026-04-04T15:30:00Z');
  });

  it('uses historical offsets from the time-zone database (India +06:30 war time, 1943)', () => {
    expect(computeKundli({ ...base, date: '1943-06-01' }).birth.utcOffsetMinutes).toBe(390);
  });

  it('rejects invalid input', () => {
    expect(() => computeKundli({ ...base, time: '25:00' })).toThrow(RangeError);
    expect(() => computeKundli({ ...base, timeZone: 'Mars/Olympus' })).toThrow(RangeError);
    expect(() => computeKundli({ ...base, date: '2000-02-30' })).toThrow(RangeError);
  });
});
