import { describe, expect, it } from 'vitest';
import { longitudesVsHorizons, TOLERANCE } from './helpers/verification';

/**
 * Engine apparent tropical longitudes vs JPL Horizons DE441 (QUANTITIES=31,
 * geocentric apparent ecliptic of date), 30 instants from 1900 to 2050.
 * Tolerances are documented in docs/ACCURACY.md and defined in
 * helpers/verification.ts.
 */
describe('tropical longitudes vs JPL Horizons DE441', () => {
  for (const { body, stats: s } of longitudesVsHorizons()) {
    const tolerance = TOLERANCE.longitudeArcsec[body];
    it(`${body}: within ${tolerance}″ over 1900–2050`, () => {
      console.info(`[accuracy] ${body} longitude: n=${s.count} max=${s.maxAbs.toFixed(2)}″ mean=${s.meanAbs.toFixed(2)}″ worst=${s.worst}`);
      expect(s.count).toBe(30);
      expect(s.maxAbs).toBeLessThan(tolerance);
    });
  }
});
