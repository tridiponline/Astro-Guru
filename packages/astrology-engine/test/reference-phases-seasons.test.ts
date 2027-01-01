import { describe, expect, it } from 'vitest';
import { moonPhasesVsUsno, seasonsVsUsno, TOLERANCE } from './helpers/verification';

/**
 * Moon phases are elongation 0°, 90°, 180°, 270°. New and full moon are the
 * Amavasya and Purnima tithi ends (360° and 180°); the quarters are not tithi
 * boundaries (tithi n ends at 12n°, so 90° and 270° fall inside Shukla and
 * Krishna Ashtami, which end at 96° and 276°). Equinoxes/solstices check the
 * Sun's tropical longitude. Reference: USNO, rounded to the minute (±30 s).
 * The comparisons live in helpers/verification.ts.
 */
describe('moon phases and seasons vs USNO', () => {
  it('all 2025–2027 moon phases within 45 s', () => {
    const s = moonPhasesVsUsno();
    console.info(`[accuracy] moon phases: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    expect(s.count).toBeGreaterThan(140);
    expect(s.maxAbs).toBeLessThanOrEqual(TOLERANCE.moonPhaseSeconds);
  });

  // The Sun moves ~24 s of time per arcsecond; the engine's solar longitude
  // error vs DE441 is ≤ 2″ (≈ 49 s) and USNO rounds to ±30 s, so 90 s is the
  // documented budget (docs/ACCURACY.md).
  it('equinoxes and solstices 2025–2027 within 90 s', () => {
    const s = seasonsVsUsno();
    console.info(`[accuracy] seasons: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    expect(s.count).toBe(12);
    expect(s.maxAbs).toBeLessThanOrEqual(TOLERANCE.seasonSeconds);
  });
});
