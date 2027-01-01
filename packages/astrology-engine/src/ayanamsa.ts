import { norm360 } from './math';
import { nutationAndObliquity, ttDaysSinceJ2000, tropicalLongitude, type Body } from './ephemeris';

/**
 * Ayanamsa: the angle between the tropical (moving equinox) zodiac and the
 * sidereal zodiac.
 *
 * Lahiri (Chitrapaksha) is the standard adopted by the Government of India
 * (Calendar Reform Committee, 1955) and used by the Indian Astronomical
 * Ephemeris. It is defined by its value 23°15′00.658″ on 1956-03-21 0h TT
 * (JD 2435553.5), the revision of the original 23°15′00″ that the IAE uses
 * from 1985 (IAE 1989, p. 556, footnote). It is a "true" value: it includes
 * the nutation in longitude of that date (Swiss Ephemeris documentation
 * §2.8.5 and Appendix E, https://www.astro.com/swisseph/swisseph.htm, which
 * says so, and says only that nutation on that date was over 16″). The mean
 * value at that epoch is 23.250182778° − 0.004658035°, the anchor constant
 * Swiss Ephemeris uses for SE_SIDM_LAHIRI in its source code: 23.250182778°
 * is 23°15′00.658″, and the nutation term 0.004658035° = +16.77″ is derived
 * from that constant, not quoted from the documentation.
 * astronomy-engine's IAU 2000B nutation gives +16.81″ there, so the engine's
 * true value at the anchor is 0.04″ above the definition
 * (test/ayanamsa.test.ts).
 *
 * The mean ayanamsa at another epoch is the anchor plus the IAU 2006 general
 * precession in longitude accumulated since the anchor epoch. The "true"
 * ayanamsa adds nutation in longitude, so that
 *   sidereal = apparent tropical − true ayanamsa
 * equals the mean-equinox tropical longitude minus the mean ayanamsa (the
 * Swiss Ephemeris convention used by most Indian software).
 */

export type AyanamsaSystem = 'lahiri';

export const AYANAMSA_DEFINITIONS: Record<
  AyanamsaSystem,
  { anchorJdTT: number; anchorMeanDeg: number; description: string }
> = {
  lahiri: {
    anchorJdTT: 2435553.5,
    anchorMeanDeg: 23.250182778 - 0.004658035,
    description:
      'Lahiri (Chitrapaksha): 23°15′00.658″ true on 1956-03-21 (Indian Astronomical Ephemeris), advanced by IAU 2006 general precession',
  },
};

const J2000_JD = 2451545.0;

/** IAU 2006 general precession in longitude p_A, arcseconds, T in Julian centuries TT from J2000. */
function generalPrecessionArcsec(T: number): number {
  return (
    5028.796195 * T +
    1.1054348 * T ** 2 +
    0.00007964 * T ** 3 -
    0.000023857 * T ** 4 -
    0.0000000383 * T ** 5
  );
}

/** Mean ayanamsa in degrees at an instant. */
export function meanAyanamsa(ms: number, system: AyanamsaSystem = 'lahiri'): number {
  const def = AYANAMSA_DEFINITIONS[system];
  const T = ttDaysSinceJ2000(ms) / 36525;
  const T0 = (def.anchorJdTT - J2000_JD) / 36525;
  return def.anchorMeanDeg + (generalPrecessionArcsec(T) - generalPrecessionArcsec(T0)) / 3600;
}

/** True ayanamsa (mean + nutation in longitude), degrees. */
export function trueAyanamsa(ms: number, system: AyanamsaSystem = 'lahiri'): number {
  return meanAyanamsa(ms, system) + nutationAndObliquity(ms).dpsi;
}

/** Convert an apparent tropical longitude at `ms` to a sidereal longitude. */
export function toSidereal(tropicalDeg: number, ms: number, system: AyanamsaSystem = 'lahiri'): number {
  return norm360(tropicalDeg - trueAyanamsa(ms, system));
}

/** Sidereal (nirayana) longitude of a body. */
export function siderealLongitude(body: Body, ms: number, system: AyanamsaSystem = 'lahiri'): number {
  return toSidereal(tropicalLongitude(body, ms), ms, system);
}
