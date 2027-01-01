import { describe, expect, it } from 'vitest';
import { meanAyanamsa, trueAyanamsa } from '../src/ayanamsa';
import {
  instantOfJdTT,
  lahiriAnchorCheck,
  meanAyanamsaVsIae,
  provenance,
  spicaSiderealLongitude,
  spicaVsPublished,
  TOLERANCE,
} from './helpers/verification';

/**
 * Lahiri (Chitrapaksha) ayanamsa (ENG-03, audit CALC-6). The ayanamsa is a
 * convention, so the checks are against its published definition and
 * published values, not against an observation:
 *
 * - the definition, 23°15′00.658″ (true) on 1956-03-21 0h TT, from the
 *   Indian Astronomical Ephemeris (IAE) 1989 p. 556;
 * - mean ayanamsa values printed in IAE 1989 p. 512 and IAE 2019 p. 429;
 * - Spica's sidereal longitude under standard Lahiri as given by the Swiss
 *   Ephemeris documentation.
 *
 * IAE values are taken from the Swiss Ephemeris documentation, which quotes
 * them (fixture: published-ayanamsa.json, with URL and retrieval date).
 */
const ARCSEC = 1 / 3600;

describe('Lahiri ayanamsa', () => {
  it('fixture records its source and retrieval date', () => {
    const p = provenance('published-ayanamsa.json');
    expect(p.source).toMatch(/Swiss Ephemeris documentation/);
    expect(p.retrievedAt).toBe('2026-12-31');
  });

  it('reproduces the IAE definition 23°15′00.658″ (true) on 1956-03-21 0h TT within 0.1″', () => {
    const c = lahiriAnchorCheck();
    expect(c.expectedDeg).toBeCloseTo(23 + 15 / 60 + 0.658 / 3600, 12);
    // Measured +0.042″: the mean anchor (Swiss Ephemeris constant
    // 23.250182778° − 0.004658035°) assumes nutation +16.77″;
    // astronomy-engine's IAU 2000B nutation gives +16.81″ at that instant.
    expect(Math.abs(c.deltaArcsec)).toBeLessThan(TOLERANCE.lahiriAnchorArcsec);
    expect(c.deltaArcsec).toBeGreaterThan(0.03);
    expect(c.deltaArcsec).toBeLessThan(0.05);
  });

  it('mean value at J2000.0 is 23°51′25.40″ (23.857056°), IAU 2006 precession from the anchor', () => {
    // Pinned engine value (anchor + IAU 2006 general precession). IAE 2019
    // prints 23°51′25.53″ with IAU 1976 precession; see the next test.
    const j2000 = instantOfJdTT(2451545.0);
    expect(Math.abs(meanAyanamsa(j2000) - 23.857056) / ARCSEC).toBeLessThan(0.01);
  });

  it('agrees with mean ayanamsa values printed in the IAE (1989–2020) within 0.3″', () => {
    const checks = meanAyanamsaVsIae();
    expect(checks).toHaveLength(5);
    for (const c of checks) {
      expect(Math.abs(c.deltaArcsec), c.citedAs).toBeLessThan(TOLERANCE.iaeMeanAyanamsaArcsec);
    }
    // The engine sits below IAE by the IAU 2006 vs IAU 1976 precession-rate
    // difference (0.30″/century since 1956): −0.06″ in 1989, −0.13″ at J2000,
    // −0.25″ in 2019–2020.
    expect(checks.every((c) => c.deltaArcsec < 0)).toBe(true);
  });

  // A consistency check, not an independent validation: the source states
  // neither convention nor instant, and the fixture reads each value the way
  // that reproduces it (true position for 179°59′04″ and 179°59′08″, apparent
  // position at J2000.0 for 179°58′58″). Under the other reading the engine
  // misses by about 5″, so the agreement depends on that choice.
  it('places Spica about 1′ short of 180°, as the Swiss Ephemeris documentation gives for standard Lahiri', () => {
    const checks = spicaVsPublished();
    expect(checks).toHaveLength(3);
    for (const c of checks) {
      expect(Math.abs(c.deltaArcsec), c.citedAs).toBeLessThan(TOLERANCE.spicaArcsec);
      expect(Math.abs(c.oppositeReadingDeltaArcsec), c.citedAs).toBeGreaterThan(4);
    }
    // docs/ACCURACY.md quotes 179.984° (true position of date at J2000.0).
    expect(spicaSiderealLongitude(instantOfJdTT(2451545.0), false)).toBeCloseTo(179.984, 3);
  });

  // IAU 2006 general precession in longitude: 5028.796″ per Julian century at
  // J2000 plus 1.105″/century² (Capitaine et al. 2003), about 50.29″ a year now.
  it('true ayanamsa = mean ayanamsa + nutation in longitude, and grows about 50.3″ a year', () => {
    const t = Date.UTC(2026, 0, 15);
    const yearLater = t + 365.25 * 86_400_000;
    expect((meanAyanamsa(yearLater) - meanAyanamsa(t)) / ARCSEC).toBeCloseTo(50.29, 1);
    // Nutation in longitude never exceeds about 17.3″ in magnitude.
    expect(Math.abs(trueAyanamsa(t) - meanAyanamsa(t)) / ARCSEC).toBeLessThan(17.5);
  });
});
