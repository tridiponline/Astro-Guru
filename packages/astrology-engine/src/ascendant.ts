import { atan2Deg, cosDeg, norm360, sinDeg, tanDeg } from './math';
import { greenwichApparentSiderealDeg, nutationAndObliquity } from './ephemeris';

/**
 * Ascendant (Lagna) and Midheaven, tropical, on the true ecliptic of date.
 *
 * RAMC = local apparent sidereal time (GAST + east longitude), ε = true
 * obliquity. Standard spherical-astronomy formulas:
 *   MC  = atan2(sin RAMC, cos RAMC · cos ε)
 *   ASC = atan2(cos RAMC, −(sin RAMC · cos ε + tan φ · sin ε))
 * The ascendant is the ecliptic point rising on the eastern horizon; the test
 * suite checks that property directly with an independent horizon transform.
 */

export function localSiderealDeg(ms: number, longitude: number): number {
  return norm360(greenwichApparentSiderealDeg(ms) + longitude);
}

export function tropicalAscendant(ms: number, latitude: number, longitude: number): number {
  if (Math.abs(latitude) >= 89.9) throw new RangeError('Ascendant is undefined at the poles');
  const ramc = localSiderealDeg(ms, longitude);
  const eps = nutationAndObliquity(ms).trueObliquity;
  return norm360(atan2Deg(cosDeg(ramc), -(sinDeg(ramc) * cosDeg(eps) + tanDeg(latitude) * sinDeg(eps))));
}

export function tropicalMidheaven(ms: number, longitude: number): number {
  const ramc = localSiderealDeg(ms, longitude);
  const eps = nutationAndObliquity(ms).trueObliquity;
  return norm360(atan2Deg(sinDeg(ramc), cosDeg(ramc) * cosDeg(eps)));
}
