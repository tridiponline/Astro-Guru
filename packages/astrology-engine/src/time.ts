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

/** UTC epoch ms of local midnight that starts `date` in `timeZone`. */
export function startOfLocalDay(date: string, timeZone: string): number {
  assertValidZone(timeZone);
  const { year, month, day } = parseCivilDate(date);
  return DateTime.fromObject({ year, month, day }, { zone: timeZone }).startOf('day').toMillis();
}

/** UTC epoch ms of the local midnight that ends `date` (start of the next day). */
export function endOfLocalDay(date: string, timeZone: string): number {
  assertValidZone(timeZone);
  const { year, month, day } = parseCivilDate(date);
  return DateTime.fromObject({ year, month, day }, { zone: timeZone })
    .plus({ days: 1 })
    .startOf('day')
    .toMillis();
}

/**
 * UTC epoch ms of the local midnight one civil day after the local midnight
 * `midnightMs`: the end of the day that starts there. Same instant as
 * endOfLocalDay for that day, without needing its date string.
 */
export function nextLocalMidnight(midnightMs: number, timeZone: string): number {
  assertValidZone(timeZone);
  return DateTime.fromMillis(midnightMs, { zone: timeZone }).plus({ days: 1 }).startOf('day').toMillis();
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
