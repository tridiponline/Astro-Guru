import { describe, expect, it } from 'vitest';
import { tropicalPosition, type Body } from '../src/ephemeris';
import { angleDiff } from '../src/math';
import { jdToMs, loadFixture, stats, type HorizonsInstantsFixture } from './helpers/reference';

/**
 * Engine apparent tropical longitudes vs JPL Horizons DE441 (QUANTITIES=31,
 * geocentric apparent ecliptic of date), 30 instants from 1900 to 2050.
 * Tolerances are documented in docs/ACCURACY.md.
 */
const fixture = loadFixture<HorizonsInstantsFixture>('horizons-longitudes.json');

// Max |error| allowed, arcseconds.
const TOLERANCE_ARCSEC: Record<Body, number> = {
  sun: 3,
  moon: 15,
  mercury: 10,
  venus: 15,
  mars: 10,
  jupiter: 10,
  saturn: 15,
  uranus: 15,
  neptune: 25,
  pluto: 10,
};

describe('tropical longitudes vs JPL Horizons DE441', () => {
  for (const entry of fixture.bodies) {
    const body = entry.body as Body;
    it(`${body}: within ${TOLERANCE_ARCSEC[body]}″ over 1900–2050`, () => {
      const errors = entry.rows.map(([jd, lon]) => {
        const ms = jdToMs(jd);
        const engine = tropicalPosition(body, ms).longitude;
        return { value: angleDiff(engine, lon) * 3600, label: new Date(ms).toISOString() };
      });
      const s = stats(errors);
      console.info(`[accuracy] ${body} longitude: n=${s.count} max=${s.maxAbs.toFixed(2)}″ mean=${s.meanAbs.toFixed(2)}″ worst=${s.worst}`);
      expect(s.count).toBe(30);
      expect(s.maxAbs).toBeLessThan(TOLERANCE_ARCSEC[body]);
    });
  }
});
