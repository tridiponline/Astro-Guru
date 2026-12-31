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

/** Next sunrise strictly after `fromMs` within `limitDays`. */
export function nextSunrise(loc: GeoLocation, fromMs: number, limitDays = 2, convention: RiseSetConvention = 'upper-limb-refracted'): number | null {
  return search(A.Body.Sun, loc, 1, fromMs, limitDays, convention);
}

/** Most recent sunset strictly before `fromMs` within `limitDays`. */
export function previousSunset(loc: GeoLocation, fromMs: number, limitDays = 2, convention: RiseSetConvention = 'upper-limb-refracted'): number | null {
  return search(A.Body.Sun, loc, -1, fromMs, -limitDays, convention);
}

/** Next sunset strictly after `fromMs` within `limitDays`. */
export function nextSunset(loc: GeoLocation, fromMs: number, limitDays = 2, convention: RiseSetConvention = 'upper-limb-refracted'): number | null {
  return search(A.Body.Sun, loc, -1, fromMs, limitDays, convention);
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
  const start = startOfLocalDay(date, timeZone);
  const end = endOfLocalDay(date, timeZone);
  const days = (end - start) / MS_PER_DAY;
  const b = body === 'sun' ? A.Body.Sun : A.Body.Moon;
  const rise = search(b, loc, 1, start, days, convention);
  const set = search(b, loc, -1, start, days, convention);
  return { rise: rise !== null && rise < end ? rise : null, set: set !== null && set < end ? set : null };
}

/** Solar transit (local apparent noon) after `fromMs`. */
export function nextSolarNoon(loc: GeoLocation, fromMs: number): number {
  const ev = A.SearchHourAngle(A.Body.Sun, observer(loc), 0, new Date(fromMs), 1);
  return ev.time.date.getTime();
}
