import { describe, expect, it } from 'vitest';
import { riseSetOnLocalDay } from '../src/riseSet';
import { REFERENCE_LOCATIONS } from './fixtures/reference-plan';
import { riseSetVsUsno, TOLERANCE } from './helpers/verification';

/**
 * Sun and Moon rise/set vs the US Naval Observatory (16 locations × 7 dates,
 * including DST zones, UTC+5:45, high latitude and polar day/night).
 * USNO rounds to the minute, so a perfect engine can differ by up to 30 s.
 * The comparison itself lives in helpers/verification.ts, shared with the
 * calculation verification register.
 */
const locById = new Map(REFERENCE_LOCATIONS.map((l) => [l.id, l]));

describe('rise and set vs USNO', () => {
  it('sunrise/sunset within 45 s at all locations, and polar day/night detected', () => {
    const { stats: s, presenceMismatches } = riseSetVsUsno('sun');
    console.info(`[accuracy] sunrise/sunset: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    expect(presenceMismatches).toEqual([]);
    expect(s.count).toBeGreaterThan(200);
    expect(s.maxAbs).toBeLessThanOrEqual(TOLERANCE.riseSetSeconds);
  });

  it('moonrise/moonset within 45 s at all locations', () => {
    const { stats: s, presenceMismatches } = riseSetVsUsno('moon');
    console.info(`[accuracy] moonrise/moonset: n=${s.count} max=${s.maxAbs.toFixed(1)}s mean=${s.meanAbs.toFixed(1)}s worst=${s.worst}`);
    expect(presenceMismatches).toEqual([]);
    expect(s.count).toBeGreaterThan(180);
    expect(s.maxAbs).toBeLessThanOrEqual(TOLERANCE.riseSetSeconds);
  });

  it('reports no sunrise during polar night in Tromsø', () => {
    const loc = locById.get('tromso')!;
    const r = riseSetOnLocalDay('sun', '2025-12-21', loc.timeZone, loc);
    expect(r).toEqual({ rise: null, set: null });
  });
});
