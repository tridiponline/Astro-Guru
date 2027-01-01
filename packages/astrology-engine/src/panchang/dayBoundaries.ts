import { MS_PER_DAY } from '../math';
import { firstOnLocalDay, nextSunrise, nextSunset, previousSunset, type GeoLocation, type RiseSetConvention } from '../riseSet';
import { endOfLocalDay, startOfLocalDay } from '../time';
import { assertValidPlaceAndDate } from '../validate';

/**
 * Why some sunrise-based divisions of a day are missing. They occur only in
 * polar regions, where the Sun can stay above or below the horizon for a day
 * or more.
 *
 * - `no-sunrise`: no sunrise on the civil date; the Panchang covers the civil
 *   day (local midnight to midnight) and has no time-of-day periods.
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
  /** The sunrise that ends the Hindu day; null when no night shorter than 24 h follows. */
  nextSunrise: number | null;
  /** The sunset that began the night before `sunrise`; null if that night lasted 24 h or more. */
  previousSunset: number | null;
  /**
   * The span the Panchang's limbs are listed for: sunrise to next sunrise;
   * sunrise to the end of the civil day (or to the sunset, if later) when
   * there is no next sunrise; the civil day when there is no sunrise.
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
  const warnings: PanchangWarning[] = [];

  if (civilRise === null) {
    const civilSet = firstOnLocalDay('sun', -1, date, timeZone, location, convention);
    warnings.push('no-sunrise');
    if (civilSet === null) warnings.push('no-sunset');
    return { sunrise: null, sunset: civilSet, nextSunrise: null, previousSunset: null, start: dayStart, end: dayEnd, warnings };
  }

  const rise = civilRise;
  const limitDays = POLAR_SPAN_MS / MS_PER_DAY;
  const sunset = nextSunset(location, rise, limitDays, convention);
  // Searched from a minute after sunrise (as the day summaries always have),
  // then kept only if the night is shorter than 24 h.
  const following = sunset !== null ? nextSunrise(location, rise + 60_000, 2 * limitDays, convention) : null;
  const next = following !== null && sunset !== null && following - sunset < POLAR_SPAN_MS ? following : null;
  const previous = opts.previousSunset === false ? null : previousSunset(location, rise, limitDays, convention);

  if (sunset === null) warnings.push('no-sunset-after-sunrise');
  else if (next === null) warnings.push('no-next-sunrise');
  if (opts.previousSunset !== false && previous === null) warnings.push('no-previous-sunset');

  return {
    sunrise: rise,
    sunset,
    nextSunrise: next,
    previousSunset: previous,
    start: rise,
    end: next ?? Math.max(dayEnd, sunset ?? dayEnd),
    warnings,
  };
}
