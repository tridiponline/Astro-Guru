import { norm360 } from './math';
import { tropicalLongitude } from './ephemeris';
import { trueAyanamsa, type AyanamsaSystem } from './ayanamsa';
import { findNextCrossing, findPreviousCrossing } from './search';

/**
 * The angles from which the Panchang limbs are derived.
 *
 * - Elongation (Moon − Sun) is independent of the ayanamsa: tithi, karana,
 *   paksha and moon phases.
 * - Sidereal Moon: nakshatra and Moon sign (rashi).
 * - Sidereal Sun + sidereal Moon: yoga.
 * - Sidereal Sun: solar sign and sankranti.
 */

export function elongation(ms: number): number {
  return norm360(tropicalLongitude('moon', ms) - tropicalLongitude('sun', ms));
}

export function moonSidereal(ms: number, system: AyanamsaSystem = 'lahiri'): number {
  return norm360(tropicalLongitude('moon', ms) - trueAyanamsa(ms, system));
}

export function sunSidereal(ms: number, system: AyanamsaSystem = 'lahiri'): number {
  return norm360(tropicalLongitude('sun', ms) - trueAyanamsa(ms, system));
}

export function sunMoonSiderealSum(ms: number, system: AyanamsaSystem = 'lahiri'): number {
  const ay = trueAyanamsa(ms, system);
  return norm360(tropicalLongitude('moon', ms) + tropicalLongitude('sun', ms) - 2 * ay);
}

const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Sampling parameters that keep each step well under 90° of motion. */
export const LUNAR_SEARCH = { stepMs: 6 * HOUR, maxMs: 40 * DAY } as const;
export const SOLAR_SEARCH = { stepMs: 2 * DAY, maxMs: 400 * DAY } as const;

export type MoonPhaseTarget = 0 | 90 | 180 | 270;

/** Next instant after `fromMs` when the Moon−Sun elongation equals `target`. */
export function nextMoonPhase(target: MoonPhaseTarget, fromMs: number): number {
  const t = findNextCrossing(elongation, target, fromMs, LUNAR_SEARCH);
  if (t === null) throw new Error('Moon phase not found within 40 days');
  return t;
}

export function previousMoonPhase(target: MoonPhaseTarget, fromMs: number): number {
  const t = findPreviousCrossing(elongation, target, fromMs, LUNAR_SEARCH);
  if (t === null) throw new Error('Moon phase not found within 40 days');
  return t;
}

/** Next instant after `fromMs` when the Sun's sidereal longitude equals `target` (a sankranti when target is a multiple of 30). */
export function nextSunSiderealCrossing(target: number, fromMs: number, system: AyanamsaSystem = 'lahiri'): number {
  const t = findNextCrossing((ms) => sunSidereal(ms, system), target, fromMs, SOLAR_SEARCH);
  if (t === null) throw new Error('Solar crossing not found within 400 days');
  return t;
}

/** Next instant after `fromMs` when the Sun's tropical longitude equals `target` (equinoxes/solstices). */
export function nextSunTropicalCrossing(target: number, fromMs: number): number {
  const t = findNextCrossing((ms) => tropicalLongitude('sun', ms), target, fromMs, SOLAR_SEARCH);
  if (t === null) throw new Error('Solar crossing not found within 400 days');
  return t;
}
