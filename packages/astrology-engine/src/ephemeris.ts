import * as A from 'astronomy-engine';
import { angleDiff, atan2Deg, norm360 } from './math';

/**
 * Geocentric apparent positions on the true ecliptic and equinox of date
 * ("tropical" longitudes), computed with Astronomy Engine 2.1.19:
 *
 * - Sun: VSOP87 Earth, corrected for light time (aberration) — `SunPosition`.
 * - Moon: NAO Improved Lunar Ephemeris (Brown) — `EclipticGeoMoon`.
 * - Planets: VSOP87 / TOP2013 (Pluto) with light time and aberration —
 *   `GeoVector(body, t, true)` rotated to the true ecliptic of date.
 * - Lunar nodes: mean node (Meeus, Astronomical Algorithms eq. 47.7, plus
 *   nutation in longitude) or true (osculating) node from the Moon's state
 *   vector.
 *
 * Accuracy is verified against JPL Horizons (DE441) in the test suite; see
 * docs/ACCURACY.md.
 */

export type Planet = 'sun' | 'moon' | 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn';
export type OuterPlanet = 'uranus' | 'neptune' | 'pluto';
export type Body = Planet | OuterPlanet;
export type NodeType = 'mean' | 'true';

export const ENGINE_EPHEMERIS = 'astronomy-engine 2.1.19 (VSOP87, NAO ILE lunar theory, IAU2000B nutation)';

const BODY_MAP: Record<Exclude<Body, 'sun' | 'moon'>, A.Body> = {
  mercury: A.Body.Mercury,
  venus: A.Body.Venus,
  mars: A.Body.Mars,
  jupiter: A.Body.Jupiter,
  saturn: A.Body.Saturn,
  uranus: A.Body.Uranus,
  neptune: A.Body.Neptune,
  pluto: A.Body.Pluto,
};

export interface EclipticPosition {
  /** Tropical ecliptic longitude, degrees [0, 360). */
  longitude: number;
  /** Ecliptic latitude, degrees. */
  latitude: number;
  /** Geocentric distance in AU (not defined for nodes: 0). */
  distanceAu: number;
}

function astroTime(ms: number): A.AstroTime {
  return A.MakeTime(new Date(ms));
}

/** Days of Terrestrial Time since J2000.0 for an instant. */
export function ttDaysSinceJ2000(ms: number): number {
  return astroTime(ms).tt;
}

/** Nutation in longitude Δψ (degrees) and true obliquity ε (degrees). */
export function nutationAndObliquity(ms: number): { dpsi: number; trueObliquity: number; meanObliquity: number } {
  const tilt = A.e_tilt(astroTime(ms));
  return { dpsi: tilt.dpsi / 3600, trueObliquity: tilt.tobl, meanObliquity: tilt.mobl };
}

/** Greenwich apparent sidereal time in degrees. */
export function greenwichApparentSiderealDeg(ms: number): number {
  return norm360(A.SiderealTime(new Date(ms)) * 15);
}

/** Apparent tropical position of a body (true ecliptic and equinox of date). */
export function tropicalPosition(body: Body, ms: number): EclipticPosition {
  if (body === 'sun') {
    const s = A.SunPosition(new Date(ms));
    return { longitude: norm360(s.elon), latitude: s.elat, distanceAu: s.vec.Length() };
  }
  if (body === 'moon') {
    const m = A.EclipticGeoMoon(new Date(ms));
    return { longitude: norm360(m.lon), latitude: m.lat, distanceAu: m.dist };
  }
  const vec = A.GeoVector(BODY_MAP[body], new Date(ms), true);
  const ecl = A.Ecliptic(vec);
  return { longitude: norm360(ecl.elon), latitude: ecl.elat, distanceAu: vec.Length() };
}

export function tropicalLongitude(body: Body, ms: number): number {
  return tropicalPosition(body, ms).longitude;
}

/**
 * Mean longitude of the Moon's ascending node (Rahu), referred to the true
 * equinox of date (mean node + Δψ). Meeus eq. 47.7.
 */
export function meanNodeLongitude(ms: number): number {
  const T = ttDaysSinceJ2000(ms) / 36525;
  const omega =
    125.0445479 - 1934.1362891 * T + 0.0020754 * T * T + (T * T * T) / 467441 - (T * T * T * T) / 60616000;
  return norm360(omega + nutationAndObliquity(ms).dpsi);
}

/**
 * True (osculating) ascending node of the Moon: the node of the instantaneous
 * Keplerian orbit given by the Moon's geocentric position and velocity,
 * expressed on the true ecliptic of date.
 */
export function trueNodeLongitude(ms: number): number {
  const date = new Date(ms);
  return osculatingNode(A.RotateState(A.Rotation_EQJ_ECT(date), A.GeoMoonState(date)));
}

/**
 * The same osculating node on the J2000 mean ecliptic and equinox, the frame
 * JPL Horizons uses for osculating elements; the accuracy tests compare the
 * two directly.
 */
export function osculatingNodeJ2000(ms: number): number {
  return osculatingNode(A.RotateState(A.Rotation_EQJ_ECL(), A.GeoMoonState(new Date(ms))));
}

function osculatingNode(state: A.StateVector): number {
  // Angular momentum h = r × v; the ascending node direction is ẑ × h.
  const hx = state.y * state.vz - state.z * state.vy;
  const hy = state.z * state.vx - state.x * state.vz;
  return norm360(atan2Deg(hx, -hy));
}

export function nodeLongitude(type: NodeType, ms: number): number {
  return type === 'true' ? trueNodeLongitude(ms) : meanNodeLongitude(ms);
}

/**
 * Longitudinal speed in degrees per day by central difference over ±1 hour.
 * Negative values mean the body is retrograde.
 */
export function longitudeSpeed(fn: (ms: number) => number, ms: number): number {
  const h = 3_600_000;
  return angleDiff(fn(ms + h), fn(ms - h)) * 12;
}
