import * as A from 'astronomy-engine';
import { endOfLocalDay, startOfLocalDay } from './time';
import { MS_PER_DAY } from './math';

/**
 * Rise and set times.
 *
 * Default convention ("upper-limb-refracted"): the instant the upper limb of
 * the Sun (or Moon) touches the sea-level horizon, with standard atmospheric
 * refraction (34′). This is the convention of the US Naval Observatory, the
 * Astronomical Almanac and Drik-style Panchangs, and it is what the reference
 * tests compare against.
 *
 * Alternative ("center-unrefracted"): the geometric centre of the disc on the
 * horizon with no refraction, used by some traditional (Surya Siddhanta
 * influenced) almanacs. Sunrise is a few minutes later and sunset earlier.
 */

export type RiseSetConvention = 'upper-limb-refracted' | 'center-unrefracted';

export interface GeoLocation {
  latitude: number;
  longitude: number;
  /** Metres above sea level (default 0). Only used for observer geometry. */
  elevation?: number;
}

function observer(loc: GeoLocation): A.Observer {
  return new A.Observer(loc.latitude, loc.longitude, loc.elevation ?? 0);
}

function search(
  body: A.Body,
  loc: GeoLocation,
  direction: 1 | -1,
  fromMs: number,
  limitDays: number,
  convention: RiseSetConvention,
): number | null {
  const obs = observer(loc);
  const t =
    convention === 'upper-limb-refracted'
      ? A.SearchRiseSet(body, obs, direction, new Date(fromMs), limitDays)
      : A.SearchAltitude(body, obs, direction, new Date(fromMs), limitDays, 0);
  return t ? t.date.getTime() : null;
}

/** Results this close to the start of a search are the start instant itself. */
const AT_START_MS = 1000;
const RESTART_MS = 60_000;

/**
 * A search for the next (or, with negative `limitDays`, the previous) event
 * that never returns the start instant. When a search starts exactly on a
 * rise or set, astronomy-engine can report the start instant, and for a Sun
 * that crosses the horizon slowly it may do so even when looking for the
 * other kind of event: at Tromsø, a backward search for the sunset from the
 * sunrise of 2026-05-17, 2026-05-18, 2026-07-26 and 2026-07-27 returned that
 * sunrise. Such a result is dropped and the search repeated from 60 s
 * further on, so no event closer than that to the start is reported.
 */
function searchFromInstant(
  body: A.Body,
  loc: GeoLocation,
  direction: 1 | -1,
  fromMs: number,
  limitDays: number,
  convention: RiseSetConvention,
): number | null {
  const t = search(body, loc, direction, fromMs, limitDays, convention);
  if (t === null || Math.abs(t - fromMs) >= AT_START_MS) return t;
  const step = limitDays < 0 ? -RESTART_MS : RESTART_MS;
  const rest = limitDays - step / MS_PER_DAY;
  if (Math.sign(rest) !== Math.sign(limitDays)) return null;
  return search(body, loc, direction, fromMs + step, rest, convention);
}

/** Next sunrise strictly after `fromMs` within `limitDays`. */
export function nextSunrise(loc: GeoLocation, fromMs: number, limitDays = 2, convention: RiseSetConvention = 'upper-limb-refracted'): number | null {
  return searchFromInstant(A.Body.Sun, loc, 1, fromMs, limitDays, convention);
}

/** Most recent sunset strictly before `fromMs` within `limitDays`. */
export function previousSunset(loc: GeoLocation, fromMs: number, limitDays = 2, convention: RiseSetConvention = 'upper-limb-refracted'): number | null {
  return searchFromInstant(A.Body.Sun, loc, -1, fromMs, -limitDays, convention);
}

/** Next sunset strictly after `fromMs` within `limitDays`. */
export function nextSunset(loc: GeoLocation, fromMs: number, limitDays = 2, convention: RiseSetConvention = 'upper-limb-refracted'): number | null {
  return searchFromInstant(A.Body.Sun, loc, -1, fromMs, limitDays, convention);
}

export interface LocalDayRiseSet {
  rise: number | null;
  set: number | null;
}

/** First rise and first set of a body within the local civil day `date`. */
export function riseSetOnLocalDay(
  body: 'sun' | 'moon',
  date: string,
  timeZone: string,
  loc: GeoLocation,
  convention: RiseSetConvention = 'upper-limb-refracted',
): LocalDayRiseSet {
  return { rise: firstOnLocalDay(body, 1, date, timeZone, loc, convention), set: firstOnLocalDay(body, -1, date, timeZone, loc, convention) };
}

/** First rise (direction 1) or set (-1) of a body within the local civil day `date`, or null. */
export function firstOnLocalDay(
  body: 'sun' | 'moon',
  direction: 1 | -1,
  date: string,
  timeZone: string,
  loc: GeoLocation,
  convention: RiseSetConvention = 'upper-limb-refracted',
): number | null {
  return firstBetween(body, direction, startOfLocalDay(date, timeZone), endOfLocalDay(date, timeZone), loc, convention);
}

/** First rise (direction 1) or set (-1) of a body at or after `startMs` and before `endMs`, or null. */
export function firstBetween(
  body: 'sun' | 'moon',
  direction: 1 | -1,
  startMs: number,
  endMs: number,
  loc: GeoLocation,
  convention: RiseSetConvention = 'upper-limb-refracted',
): number | null {
  const t = search(body === 'sun' ? A.Body.Sun : A.Body.Moon, loc, direction, startMs, (endMs - startMs) / MS_PER_DAY, convention);
  return t !== null && t < endMs ? t : null;
}

/** Solar transit (local apparent noon) after `fromMs`. */
export function nextSolarNoon(loc: GeoLocation, fromMs: number): number {
  const ev = A.SearchHourAngle(A.Body.Sun, observer(loc), 0, new Date(fromMs), 1);
  return ev.time.date.getTime();
}
