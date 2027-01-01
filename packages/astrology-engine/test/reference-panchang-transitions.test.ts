import { describe, expect, it } from 'vitest';
import { LIMBS, TOLERANCE, transitionsVsHorizons } from './helpers/verification';

/**
 * Independent check of Panchang limb boundaries: at every transition instant
 * the engine reports, JPL DE441 Sun/Moon longitudes (interpolated from hourly
 * Horizons samples) must put the relevant angle on the boundary. The angle
 * error is converted to a time error using the JPL rate of change.
 *
 * Nakshatra and yoga apply the engine's Lahiri ayanamsa to the JPL longitudes
 * (the ayanamsa is a definition, not an observable; it is checked separately
 * in ayanamsa.test.ts); tithi and karana are ayanamsa-free.
 */
describe('Panchang transitions vs JPL Horizons DE441', () => {
  const results = transitionsVsHorizons();

  for (const limb of LIMBS) {
    it(`${limb} boundaries agree with DE441 within ${TOLERANCE.transitionSeconds} s`, () => {
      const s = results[limb];
      console.info(
        `[accuracy] ${limb} boundaries: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`,
      );
      expect(s.count).toBeGreaterThan(5);
      expect(s.maxAbs).toBeLessThanOrEqual(TOLERANCE.transitionSeconds);
    });
  }
});
