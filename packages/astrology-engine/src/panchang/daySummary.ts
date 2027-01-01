import { elongation, moonSidereal } from '../lunar';
import type { GeoLocation, RiseSetConvention } from '../riseSet';
import { addDays, localDateExists, toLocalIso, weekdayOf } from '../time';
import { hinduDayBounds } from './dayBoundaries';
import { NAKSHATRA_KEYS, VARA_KEYS, tithiKey, type NakshatraKey, type TithiKey, type VaraKey } from './tables';
import { sunriseBoundaryFlags, type SunriseBoundaryFlag } from './udaya';

/**
 * Light-weight per-day summary for month grids: sunrise, the tithi(s)
 * observed that day (udaya tithi plus any kshaya tithi), and the nakshatra at
 * sunrise. About 20× cheaper than computePanchang because it needs no
 * transition searches; tests check it agrees with the full Panchang. It uses
 * the Panchang's own day boundaries (hinduDayBounds), so polar transition days
 * start at the same sunrise in both.
 */
export interface DaySummary {
  date: string;
  vara: VaraKey;
  sunrise: string | null;
  /** Observed tithi numbers 1–30 (usually one; two when a tithi is kshaya). */
  tithis: Array<{ number: number; key: TithiKey; paksha: 'shukla' | 'krishna' }>;
  nakshatra: NakshatraKey;
  /** Tithi boundaries within the error budget of the sunrise or the next sunrise (audit CALC-8); the same as the Panchang's `nearBoundary`. */
  nearBoundary: SunriseBoundaryFlag[];
}

export function computeDaySummary(
  date: string,
  location: GeoLocation,
  timeZone: string,
  convention: RiseSetConvention = 'upper-limb-refracted',
): DaySummary {
  // Validates the input (the same check as computePanchang and computeKundli).
  const day = hinduDayBounds(date, timeZone, location, convention, { previousSunset: false });
  const rise = day.sunrise;
  const ref = day.start;
  const next = day.nextSunrise;
  const t0 = Math.floor(elongation(ref) / 12);
  const tithiNumbers = [t0 + 1];
  if (next !== null) {
    const t1 = Math.floor(elongation(next) / 12);
    // A tithi that starts and ends between the two sunrises is kshaya.
    if ((t1 - t0 + 30) % 30 === 2) tithiNumbers.push(((t0 + 1) % 30) + 1);
  }
  return {
    date,
    vara: VARA_KEYS[weekdayOf(date)]!,
    sunrise: rise !== null ? toLocalIso(rise, timeZone) : null,
    tithis: tithiNumbers.map((n) => ({ number: n, key: tithiKey(n), paksha: n <= 15 ? 'shukla' : 'krishna' })),
    nakshatra: NAKSHATRA_KEYS[Math.floor(moonSidereal(ref) / (360 / 27))]!,
    nearBoundary: sunriseBoundaryFlags(rise, next),
  };
}

export function computeMonthSummaries(year: number, month: number, location: GeoLocation, timeZone: string, convention?: RiseSetConvention): DaySummary[] {
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const out: DaySummary[] = [];
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = addDays(d, 1)) {
    // A date the zone's clock skipped (Pacific/Apia 2011-12-30) has no day and is left out.
    if (localDateExists(d, timeZone)) out.push(computeDaySummary(d, location, timeZone, convention));
  }
  return out;
}
