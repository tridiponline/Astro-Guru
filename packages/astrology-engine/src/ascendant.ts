import { atan2Deg, cosDeg, norm360, sinDeg, tanDeg } from './math';
import { greenwichApparentSiderealDeg, nutationAndObliquity } from './ephemeris';

/**
 * Ascendant (Lagna) and Midheaven, tropical, on the true ecliptic of date.
 *
 * RAMC = local apparent sidereal time (GAST + east longitude), ε = true
 * obliquity, φ = geographic latitude. Standard spherical-astronomy formulas:
 *   MC  = atan2(sin RAMC, cos RAMC · cos ε)
 *   ASC = atan2(cos RAMC, −(sin RAMC · cos ε + tan φ · sin ε))
 * The ascendant is the ecliptic point rising on the eastern horizon; the test
 * suite checks that property directly with an independent horizon transform.
 *
 * Polar circles. The ecliptic and the horizon are great circles, so they meet
 * in two opposite points, and the ASC formula fixes only the line through
 * them (tan ASC); the atan2 picks one end. Which end, geometrically: with the
 * horizon's east direction E = (−sin RAMC, cos RAMC, 0) in equatorial
 * coordinates, the point atan2 returns has E-component
 *   k · (cos ε + tan φ · sin ε · sin RAMC),  k > 0.
 * So it is the eastern point (azimuth 0°–180°) exactly when that bracket is
 * positive. Outside the polar circles (|φ| < 90° − ε) |tan φ · tan ε| < 1 and
 * the bracket is always positive. Inside them it can be negative, and the
 * formula then returns the western, setting point (about one chart in six at
 * Tromsø, 69.65° N). The eastern point is the rising one at any latitude: a
 * fixed point's altitude changes at ω · cos φ · sin A (A = azimuth from north
 * through east), which is positive for every A between 0° and 180°. So when
 * the bracket is negative the engine takes the opposite point, ASC + 180°,
 * and the ascendant is always the ecliptic point rising in the east.
 *
 * This is the convention of the Swiss Ephemeris (documentation §6.4, "House
 * cusps beyond the polar circle": "We make sure that the ascendant is always
 * in the eastern hemisphere"; §6.4.1.1: it chooses the ascendant "always as
 * the eastern rising point of the ecliptic and accepting an MC below the
 * horizon"). Like the Swiss Ephemeris, the midheaven here stays the upper
 * meridian point even when it is below the horizon. Older software (Placalc)
 * kept the MC above the horizon instead, so polar charts can differ between
 * programs. Equivalently, the raw point is the setting one exactly when
 * ASC − MC, taken in (−180°, 180°], is negative (checked numerically at
 * 5,000 random instants each at 67°, 70°, 80° and 85° N and S).
 */

export function localSiderealDeg(ms: number, longitude: number): number {
  return norm360(greenwichApparentSiderealDeg(ms) + longitude);
}

export function tropicalAscendant(ms: number, latitude: number, longitude: number): number {
  if (Math.abs(latitude) >= 89.9) throw new RangeError('Ascendant is undefined at the poles');
  const ramc = localSiderealDeg(ms, longitude);
  const eps = nutationAndObliquity(ms).trueObliquity;
  const asc = atan2Deg(cosDeg(ramc), -(sinDeg(ramc) * cosDeg(eps) + tanDeg(latitude) * sinDeg(eps)));
  // Inside the polar circles the formula can return the setting point; use the rising one (see above).
  const eastern = cosDeg(eps) + tanDeg(latitude) * sinDeg(eps) * sinDeg(ramc) > 0;
  return norm360(eastern ? asc : asc + 180);
}

export function tropicalMidheaven(ms: number, longitude: number): number {
  const ramc = localSiderealDeg(ms, longitude);
  const eps = nutationAndObliquity(ms).trueObliquity;
  return norm360(atan2Deg(sinDeg(ramc), cosDeg(ramc) * cosDeg(eps)));
}
