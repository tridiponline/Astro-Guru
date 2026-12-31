import { mod } from '../math';
import { RASHI_KEYS, type RashiKey } from '../panchang/tables';

/**
 * Navamsa (D9): each sign is divided into nine parts of 3°20′. Brihat
 * Parashara Hora Shastra (ch. 6–7): the count starts from the sign itself for
 * movable signs, from the 9th sign for fixed signs and from the 5th for dual
 * signs. That rule is equivalent to the continuous formula
 * floor(longitude × 9 / 30) mod 12, used here; the test suite checks the two
 * against each other for all 108 padas.
 */
export function navamsaSign(siderealLongitude: number): RashiKey {
  return RASHI_KEYS[mod(Math.floor((siderealLongitude * 9) / 30), 12)]!;
}

/**
 * Length of a dasha year. The Vimshottari periods themselves (120 years in
 * the nakshatra-lord order) are not in dispute; how many days a "year" has is
 * a convention that differs between software and schools, so it is an option
 * and named in every result.
 */
export const DASHA_YEAR_DAYS = {
  /** Julian year, 365.25 days (default). */
  julian: 365.25,
  /** Mean tropical (solar) year. */
  tropical: 365.242189,
  /** Savana year of 360 civil days. */
  savana: 360,
} as const;
export type DashaYear = keyof typeof DASHA_YEAR_DAYS;
