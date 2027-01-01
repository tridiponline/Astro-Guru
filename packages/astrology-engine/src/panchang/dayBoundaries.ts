import { MS_PER_DAY } from '../math';
import { firstBetween, firstOnLocalDay, nextSunrise, nextSunset, previousSunset, type GeoLocation, type RiseSetConvention } from '../riseSet';
import { endOfLocalDay, nextLocalMidnight, startOfLocalDay } from '../time';
import { assertValidPlaceAndDate } from '../validate';

/**
 * Why some sunrise-based divisions of a day are missing. They occur only in
 * polar regions, where the Sun can stay above or below the horizon for a day
 * or more.
 *
 * - `no-sunrise`: no sunrise on the civil date; the Panchang is reckoned from
 *   local midnight (until the next date's span starts, see `HinduDayBounds`)
 *   and has no time-of-day periods.
 * - `no-sunset`: no sunset on the civil date either (only with `no-sunrise`).
 * - `no-sunset-after-sunrise`: the Sun rises but stays up for 24 h or more
 *   (the midnight sun begins). Nothing that needs a sunset is given, and
 *   there is no next sunrise.
 * - `no-next-sunrise`: the Sun sets after rising but stays down for 24 h or
 *   more (the polar night begins). Daytime periods are given; night periods
 *   are not.
 * - `no-previous-sunset`: the Sun was down for 24 h or more before this
 *   sunrise (the first sunrise after the polar night), so the night before
 *   it, and Brahma Muhurta in it, cannot be divided.
 */
export const PANCHANG_WARNINGS = ['no-sunrise', 'no-sunset', 'no-sunset-after-sunrise', 'no-next-sunrise', 'no-previous-sunset'] as const;
export type PanchangWarning = (typeof PANCHANG_WARNINGS)[number];

/**
 * A daytime (sunrise → sunset) or night (sunset → sunrise) lasting this long
 * or longer is polar day or polar night, not a day or night that can be
 * divided into muhurtas, Choghadiya or Hora. Everywhere outside the polar
 * regions both are shorter than 24 h.
 */
export const POLAR_SPAN_MS = MS_PER_DAY;

/** The instants that bound one Hindu day, as UTC epoch ms. */
export interface HinduDayBounds {
  /** First sunrise on the civil date; null in polar night or polar day. */
  sunrise: number | null;
  /**
   * With a sunrise: the first sunset after it, or null if the Sun stays up
   * for 24 h or more. Without one: the first sunset on the civil date, if any.
   */
  sunset: number | null;
  /**
   * The sunrise that ends the Hindu day; null when no night shorter than 24 h
   * follows. When it falls on the next civil date it is exactly that date's
   * `sunrise`, so consecutive days meet.
   */
  nextSunrise: number | null;
  /** The sunset that began the night before `sunrise`; null if that night lasted 24 h or more. */
  previousSunset: number | null;
  /**
   * The span the Panchang's limbs are listed for. It starts at the sunrise, or
   * at local midnight on a date without one, and normally ends at the next
   * sunrise. Where there is no next sunrise, or it falls on the same civil
   * date, it ends where the next civil date's span starts (that date's first
   * sunrise, or its local midnight when it has none), or at the sunset if that
   * is later. Consecutive dates' spans therefore never leave a gap, so every
   * tithi, nakshatra, yoga and karana is listed on at least one date.
   */
  start: number;
  end: number;
  warnings: PanchangWarning[];
}

/**
 * Sunrise, sunset, next sunrise and previous sunset for a civil date, with
 * explicit warnings for whichever of them does not exist. Shared by the
 * Panchang and the month-grid day summaries so both use the same day.
 * Throws a RangeError for invalid input (assertValidPlaceAndDate).
 */
export function hinduDayBounds(
  date: string,
  timeZone: string,
  location: GeoLocation,
  convention: RiseSetConvention = 'upper-limb-refracted',
  opts: { previousSunset?: boolean } = {},
): HinduDayBounds {
  assertValidPlaceAndDate({ date, timeZone, location });
  const civilRise = firstOnLocalDay('sun', 1, date, timeZone, location, convention);
  const dayStart = startOfLocalDay(date, timeZone);
  const dayEnd = endOfLocalDay(date, timeZone);
  // The next civil date's span starts at its first sunrise, or at its local
  // midnight (= dayEnd) when it has none. The same search as that date's own
  // firstOnLocalDay, so the two agree to the millisecond.
  const nextDateRise = firstBetween('sun', 1, dayEnd, nextLocalMidnight(dayEnd, timeZone), location, convention);
  const nextDateStart = nextDateRise ?? dayEnd;
  const warnings: PanchangWarning[] = [];

  if (civilRise === null) {
    const civilSet = firstOnLocalDay('sun', -1, date, timeZone, location, convention);
    warnings.push('no-sunrise');
    if (civilSet === null) warnings.push('no-sunset');
    // Midnight to the next date's start, so the hours before the first sunrise
    // after the polar night are listed here.
    return { sunrise: null, sunset: civilSet, nextSunrise: null, previousSunset: null, start: dayStart, end: nextDateStart, warnings };
  }

  const rise = civilRise;
  const limitDays = POLAR_SPAN_MS / MS_PER_DAY;
  const sunset = nextSunset(location, rise, limitDays, convention);
  // Searched from a minute after sunrise (as the day summaries always have).
  // When that finds the next date's first sunrise, the next date's own value
  // is used: two searches for one event can differ by a fraction of a second,
  // and this date's next sunrise must be exactly the next date's sunrise so
  // that consecutive days meet. Two different sunrises are never within a
  // minute of each other (a sunset lies between them).
  let following = sunset !== null ? nextSunrise(location, rise + 60_000, 2 * limitDays, convention) : null;
  if (following !== null && nextDateRise !== null && Math.abs(following - nextDateRise) < 60_000) following = nextDateRise;
  // Kept only if the night is shorter than 24 h.
  const next = following !== null && sunset !== null && following - sunset < POLAR_SPAN_MS ? following : null;
  const previous = opts.previousSunset === false ? null : previousSunset(location, rise, limitDays, convention);

  if (sunset === null) warnings.push('no-sunset-after-sunrise');
  else if (next === null) warnings.push('no-next-sunrise');
  if (opts.previousSunset !== false && previous === null) warnings.push('no-previous-sunset');

  // A next sunrise on a later civil date is that date's first sunrise (or that
  // date has none and starts earlier), so it ends the span. Otherwise the span
  // runs on to the next date's start, or to the sunset if that is later.
  const end = Math.max(next ?? dayEnd, sunset ?? dayEnd, nextDateStart);

  return { sunrise: rise, sunset, nextSunrise: next, previousSunset: previous, start: rise, end, warnings };
}
