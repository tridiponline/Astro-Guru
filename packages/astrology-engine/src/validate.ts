import type { GeoLocation } from './riseSet';
import { assertValidZone, localDateExists, parseCivilDate } from './time';

/**
 * IANA zone names only: "Area/Location" (including Etc/…) or "UTC". Runtimes
 * also accept abbreviations such as "IST" (India, Israel or Ireland) and
 * "EST" (a fixed offset with no daylight saving), which are ambiguous or
 * misleading for a place, so they are rejected. Same rule as the domain's
 * IanaTimeZoneSchema.
 */
const IANA_NAME = /^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+-]+)+)$/;

export interface PlaceAndDate {
  /** Local civil date, YYYY-MM-DD. */
  date: string;
  location: GeoLocation;
  timeZone: string;
}

function assertCoordinate(name: string, value: unknown, limit: number): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < -limit || value > limit) {
    throw new RangeError(`${name} must be a finite number of degrees from -${limit} to ${limit}, got ${String(value)}`);
  }
}

/**
 * The one input check for engine entry points that take a place and a date
 * (Panchang, day summaries, Muhurat search, Kundli). Throws a RangeError that
 * names the bad field instead of computing from a wrapped or impossible value.
 */
export function assertValidPlaceAndDate(input: PlaceAndDate): void {
  const location = input.location as Partial<GeoLocation> | null | undefined;
  if (typeof location !== 'object' || location === null) throw new RangeError('location must be an object with latitude and longitude');
  assertCoordinate('latitude', location.latitude, 90);
  assertCoordinate('longitude', location.longitude, 180);
  if (location.elevation !== undefined && (typeof location.elevation !== 'number' || !Number.isFinite(location.elevation))) {
    throw new RangeError(`elevation must be a finite number of metres, got ${String(location.elevation)}`);
  }
  if (typeof input.date !== 'string') throw new RangeError(`Expected a date as YYYY-MM-DD, got ${String(input.date)}`);
  parseCivilDate(input.date);
  if (typeof input.timeZone !== 'string') throw new RangeError(`Unknown IANA time zone: ${String(input.timeZone)}`);
  assertValidZone(input.timeZone);
  if (!IANA_NAME.test(input.timeZone)) {
    throw new RangeError(`Ambiguous time zone "${input.timeZone}": use an IANA name such as Asia/Kolkata or Europe/London`);
  }
  // A date the zone's clock skipped has no day to compute (audit CALC-11); computing it gave the next date's sunrise under this date's weekday.
  if (!localDateExists(input.date, input.timeZone)) {
    throw new RangeError(`${input.date} did not happen in ${input.timeZone}: the clock skipped that date`);
  }
}
