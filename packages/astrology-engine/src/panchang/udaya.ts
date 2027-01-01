import { elongation } from '../lunar';
import { angleDiff, MS_PER_DAY } from '../math';
import { findNextCrossing } from '../search';

/**
 * Near-boundary flags for the decisions taken at sunrise (audit CALC-8).
 *
 * The tithi in force at sunrise (the udaya tithi) names the day and decides
 * observances such as Ekadashi, Purnima and Amavasya; the tithi at the next
 * sunrise decides whether a tithi that began during the day is kshaya. When a
 * tithi boundary lies closer to the sunrise than the engine's measured error,
 * the engine cannot tell which side of it the sunrise falls on, and other
 * almanacs may choose the other side. Such days carry a flag; the tithi
 * reported is still the computed one.
 */

/**
 * Error budget for "which tithi is in force at a sunrise", in seconds: the sum
 * of the largest errors measured against independent references in
 * docs/ACCURACY.md ("Measured agreement", captured 2026-12-31), rounded up to
 * a whole second:
 *
 * - sunrise / sunset vs USNO: 30.3 s (n = 220; 30.32 s unrounded);
 * - tithi ends vs JPL Horizons DE441: 9.3 s (n = 23; 9.34 s unrounded);
 * - 30.32 s + 9.34 s = 39.65 s, so 40 s.
 *
 * test/udaya.test.ts recomputes both maxima from the committed fixtures and
 * fails when this value is no longer their sum rounded up. The budget covers
 * the engine's own error only: an almanac that uses another sunrise
 * convention (centre of the disc, no refraction) or ephemeris can differ by
 * more.
 */
export const UDAYA_TITHI_BUDGET_SECONDS = 40;

/**
 * Stable keys of the flags.
 *
 * - `udaya-tithi-near-boundary`: a tithi boundary lies within the budget of
 *   this day's sunrise, so the day's udaya tithi may differ in other almanacs.
 * - `kshaya-tithi-near-boundary`: a tithi that began after this day's sunrise
 *   ends within the budget of the next sunrise, so whether it is kshaya on
 *   this day may differ. (When the tithi ending there is the day's own udaya
 *   tithi, only the next day's udaya tithi is in doubt, and only the next day
 *   is flagged.)
 */
export const SUNRISE_BOUNDARY_FLAGS = ['udaya-tithi-near-boundary', 'kshaya-tithi-near-boundary'] as const;
export type SunriseBoundaryFlagKey = (typeof SUNRISE_BOUNDARY_FLAGS)[number];

export interface SunriseBoundaryFlag {
  key: SunriseBoundaryFlagKey;
  /** Whether the boundary falls before or after the sunrise it is near (the next sunrise for `kshaya-tithi-near-boundary`). */
  side: 'before-sunrise' | 'after-sunrise';
  /** |boundary − sunrise| in seconds, truncated to 0.1 s; always below `budgetSeconds`. */
  marginSeconds: number;
  /** The error budget the margin was compared with (UDAYA_TITHI_BUDGET_SECONDS). */
  budgetSeconds: number;
  /** The tithi (1–30) that ends at the boundary and the one that begins there. */
  endingTithi: number;
  beginningTithi: number;
}

export interface TithiBoundary {
  /** The instant the Moon − Sun elongation reaches a multiple of 12°, UTC epoch ms (±1 ms). */
  boundaryMs: number;
  endingTithi: number;
  beginningTithi: number;
}

/**
 * The Moon − Sun elongation never changes faster than this: at most about
 * 14.5°/day (Moon at perigee, about 15.4°/day, less the Sun's 0.95°/day near
 * aphelion). A sunrise whose elongation is further than this rate times the
 * budget from a multiple of 12° cannot be within the budget of a boundary, so
 * no search is needed. test/udaya.test.ts checks the bound.
 */
export const MAX_ELONGATION_RATE_DEG_PER_DAY = 16;

/** Search bracket around the instant: the elongation never moves slower than about 10.7°/day, so a boundary passing the rate check lies well inside it. */
const BRACKET_FACTOR = 2;

/**
 * The tithi boundary strictly within `windowMs` of `instantMs`, or null, found
 * by bisection to 1 ms. For windows of up to a few hours (tithis last at
 * least about 19 hours), at most one boundary can be that close.
 */
export function tithiBoundaryNear(instantMs: number, windowMs: number = UDAYA_TITHI_BUDGET_SECONDS * 1000): TithiBoundary | null {
  const e = elongation(instantMs);
  const k = Math.round(e / 12) % 30; // the boundary at k × 12° ends tithi k (30 for k = 0) and begins tithi k + 1
  const target = k * 12;
  if (Math.abs(angleDiff(e, target)) >= (MAX_ELONGATION_RATE_DEG_PER_DAY / MS_PER_DAY) * windowMs) return null;
  const span = 2 * BRACKET_FACTOR * windowMs + 120_000;
  const from = instantMs - span / 2;
  const boundaryMs = findNextCrossing(elongation, target, from, { stepMs: span, maxMs: span, toleranceMs: 1 });
  if (boundaryMs === null || !(Math.abs(boundaryMs - instantMs) < windowMs)) return null;
  return { boundaryMs, endingTithi: k === 0 ? 30 : k, beginningTithi: k + 1 };
}

function flag(key: SunriseBoundaryFlagKey, sunriseMs: number, b: TithiBoundary): SunriseBoundaryFlag {
  return {
    key,
    side: b.boundaryMs < sunriseMs ? 'before-sunrise' : 'after-sunrise',
    marginSeconds: Math.floor(Math.abs(b.boundaryMs - sunriseMs) / 100) / 10,
    budgetSeconds: UDAYA_TITHI_BUDGET_SECONDS,
    endingTithi: b.endingTithi,
    beginningTithi: b.beginningTithi,
  };
}

/**
 * Flags for one Hindu day, from its sunrise and next sunrise (either may be
 * null in polar regions; then there is nothing to flag at it). Shared by the
 * Panchang and the day summaries, which pass the same instants
 * (hinduDayBounds), so both give the same flags.
 */
export function sunriseBoundaryFlags(sunriseMs: number | null, nextSunriseMs: number | null): SunriseBoundaryFlag[] {
  if (sunriseMs === null) return [];
  const out: SunriseBoundaryFlag[] = [];
  const atSunrise = tithiBoundaryNear(sunriseMs);
  if (atSunrise) out.push(flag('udaya-tithi-near-boundary', sunriseMs, atSunrise));
  if (nextSunriseMs !== null) {
    const udaya = Math.floor(elongation(sunriseMs) / 12) + 1;
    const atNext = tithiBoundaryNear(nextSunriseMs);
    if (atNext && atNext.endingTithi !== udaya) out.push(flag('kshaya-tithi-near-boundary', nextSunriseMs, atNext));
  }
  return out;
}
