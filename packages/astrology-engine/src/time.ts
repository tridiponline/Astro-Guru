import { DateTime, IANAZone } from 'luxon';

/**
 * Time handling. The engine works in UTC epoch milliseconds internally and uses
 * IANA time-zone names (never fixed offsets) so DST and historical offset
 * changes are resolved by the tz database bundled with the JS runtime.
 */

export function assertValidZone(timeZone: string): void {
  if (!IANAZone.isValidZone(timeZone)) {
    throw new RangeError(`Unknown IANA time zone: ${timeZone}`);
  }
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Parse a civil date string (YYYY-MM-DD) into its parts, validating it. */
export function parseCivilDate(date: string): { year: number; month: number; day: number } {
  const m = DATE_RE.exec(date);
  if (!m) throw new RangeError(`Expected a date as YYYY-MM-DD, got "${date}"`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = DateTime.utc(year, month, day);
  if (!dt.isValid || dt.month !== month || dt.day !== day) {
    throw new RangeError(`Invalid calendar date: ${date}`);
  }
  return { year, month, day };
}

const HOUR_MS = 3_600_000;

/**
 * UTC epoch ms of the first instant of `date` in `timeZone`: its local
 * midnight, or the moment of a clock change that skips midnight.
 *
 * Where the clock goes back across midnight (America/Havana on 2026-11-01,
 * 01:00 → 00:00) midnight occurs twice. The day starts at the first one, and
 * the previous day ends there (endOfLocalDay, nextLocalMidnight). Luxon alone
 * resolves such a time to either occurrence, depending on the date the code
 * runs, so consecutive Panchang days could overlap (audit TEST-5).
 */
export function startOfLocalDay(date: string, timeZone: string): number {
  assertValidZone(timeZone);
  const { year, month, day } = parseCivilDate(date);
  const guess = DateTime.fromObject({ year, month, day }, { zone: timeZone }).startOf('day').toMillis();
  // Midnight as the clock reads it, in ms; at instant t the clock reads t + offset(t).
  const midnightOnClock = DateTime.utc(year, month, day).toMillis();
  const offsetMsAt = (t: number) => Math.round(offsetMinutes(t, timeZone) * 60_000);
  let first = guess;
  // An earlier reading of the same midnight happens under an offset in force
  // shortly before the guess (a day before, for a change of a whole day).
  for (const probe of [guess - 3 * HOUR_MS, guess - 26 * HOUR_MS]) {
    const offsetMs = offsetMsAt(probe);
    const t = midnightOnClock - offsetMs;
    if (t < first && offsetMsAt(t) === offsetMs) first = t;
  }
  return first;
}

/** UTC epoch ms of the instant that ends `date`: the first instant of the next date (startOfLocalDay). */
export function endOfLocalDay(date: string, timeZone: string): number {
  return startOfLocalDay(addDays(date, 1), timeZone);
}

/**
 * Whether `date` happened at all in `timeZone`. False for a date the clock
 * skipped when a zone moved across the date line (Pacific/Apia 2011-12-30,
 * Pacific/Kiritimati 1994-12-31): such a date has no first instant of its own.
 */
export function localDateExists(date: string, timeZone: string): boolean {
  return endOfLocalDay(date, timeZone) > startOfLocalDay(date, timeZone);
}

/**
 * The end of the local date that `midnightMs` falls on (endOfLocalDay of it).
 * For a value from startOfLocalDay that is the end of that day, without
 * needing its date string; for a date the clock skipped entirely (Pacific/Apia
 * 2011-12-30) it is the end of the next date that exists.
 */
export function nextLocalMidnight(midnightMs: number, timeZone: string): number {
  assertValidZone(timeZone);
  return endOfLocalDay(localDateOf(midnightMs, timeZone), timeZone);
}

/** Convert local wall-clock date and time in a zone to UTC epoch ms. */
export function localToUtcMs(date: string, time: string, timeZone: string): number {
  assertValidZone(timeZone);
  const dt = DateTime.fromISO(`${date}T${time}`, { zone: timeZone });
  if (!dt.isValid) throw new RangeError(`Invalid local date-time: ${date}T${time} (${dt.invalidExplanation ?? ''})`);
  return dt.toMillis();
}

/** ISO-8601 timestamp with the zone's UTC offset, rounded to the second. */
export function toLocalIso(ms: number, timeZone: string): string {
  const rounded = Math.round(ms / 1000) * 1000;
  const iso = DateTime.fromMillis(rounded, { zone: timeZone }).toISO({ suppressMilliseconds: true });
  if (!iso) throw new RangeError(`Cannot format time ${ms} in ${timeZone}`);
  return iso;
}

/** Local civil date (YYYY-MM-DD) of an instant in a zone. */
export function localDateOf(ms: number, timeZone: string): string {
  const d = DateTime.fromMillis(ms, { zone: timeZone }).toISODate();
  if (!d) throw new RangeError(`Cannot format date ${ms} in ${timeZone}`);
  return d;
}

/** Add whole days to a civil date string. */
export function addDays(date: string, days: number): string {
  const { year, month, day } = parseCivilDate(date);
  const d = DateTime.utc(year, month, day).plus({ days }).toISODate();
  if (!d) throw new RangeError(`Cannot add ${days} days to ${date}`);
  return d;
}

/** Day of week for a civil date: 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: string): number {
  const { year, month, day } = parseCivilDate(date);
  return DateTime.utc(year, month, day).weekday % 7;
}

/** UTC offset in minutes of `timeZone` at instant `ms`. */
export function offsetMinutes(ms: number, timeZone: string): number {
  return DateTime.fromMillis(ms, { zone: timeZone }).offset;
}

/** A stretch of time [start, end) over which a zone's UTC offset stays the same. */
export interface OffsetStretch {
  start: number;
  end: number;
  offsetMs: number;
}

/**
 * [from, to) cut wherever `timeZone` changes its UTC offset (daylight saving,
 * a change of standard time), with each stretch's offset in milliseconds. The
 * offset is probed every hour and each change is located to the millisecond
 * by bisection. Several changes within an hour are all found, unless the
 * offset returns to its earlier value within that hour.
 */
export function utcOffsetStretches(from: number, to: number, timeZone: string): OffsetStretch[] {
  assertValidZone(timeZone);
  if (!(to > from)) return [];
  const offsetAt = (t: number) => Math.round(offsetMinutes(t, timeZone) * 60_000);
  const out: OffsetStretch[] = [];
  let start = from;
  let offset = offsetAt(from);
  let probe = from;
  while (probe < to - 1) {
    const next = Math.min(probe + HOUR_MS, to - 1);
    if (offsetAt(next) === offset) {
      probe = next;
      continue;
    }
    // The first millisecond in (probe, next] with another offset.
    let lo = probe;
    let hi = next;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (offsetAt(mid) === offset) lo = mid;
      else hi = mid;
    }
    out.push({ start, end: hi, offsetMs: offset });
    start = hi;
    offset = offsetAt(hi);
    probe = hi;
  }
  out.push({ start, end: to, offsetMs: offset });
  return out;
}

/** An instant long before any tz database transition: the zone's first (local mean time) offset applies. */
const BEFORE_TZDB_MS = Date.UTC(1000, 0, 1);
/** Instants by which every geographic zone has left local mean time. */
const MODERN_MS = [Date.UTC(2000, 0, 1), Date.UTC(2000, 6, 1)];

/**
 * Whether the tz database reads `ms` in `timeZone` as local mean time (LMT)
 * or another mean solar time of a city, rather than a standard time. Two
 * tests:
 * - the offset is not a whole number of minutes: tzdb gives LMT and city
 *   mean times to the second (Asia/Kolkata: LMT +05:53:28 before 1854,
 *   Madras time +05:21:10 until 1906), while standard times are whole minutes;
 * - or the instant is still in the zone's first period (tzdb starts every
 *   geographic zone with LMT) and the zone later changed its offset. This
 *   catches mean times that happen to be whole minutes (Indian/Maldives
 *   +04:54 until 1960). Fixed-offset zones (UTC, Etc/GMT-5) never qualify.
 */
export function isLocalMeanTime(ms: number, timeZone: string): boolean {
  const offset = offsetMinutes(ms, timeZone);
  if (Math.abs(offset - Math.round(offset)) > 1e-6) return true;
  const first = offsetMinutes(BEFORE_TZDB_MS, timeZone);
  return offset === first && MODERN_MS.some((t) => offsetMinutes(t, timeZone) !== first);
}
