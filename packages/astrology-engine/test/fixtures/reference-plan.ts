/**
 * What the reference fixtures cover. Shared by scripts/fetch-reference.ts
 * (which downloads the data) and the accuracy tests (which read it).
 * Coordinates only need to match between the engine run and the reference
 * request; they are rounded city-centre values.
 */

export interface ReferenceLocation {
  id: string;
  latitude: number;
  longitude: number;
  timeZone: string;
  note?: string;
}

export const REFERENCE_LOCATIONS: ReferenceLocation[] = [
  { id: 'new-delhi', latitude: 28.6139, longitude: 77.209, timeZone: 'Asia/Kolkata' },
  { id: 'mumbai', latitude: 19.076, longitude: 72.8777, timeZone: 'Asia/Kolkata' },
  { id: 'chennai', latitude: 13.0827, longitude: 80.2707, timeZone: 'Asia/Kolkata' },
  { id: 'kolkata', latitude: 22.5726, longitude: 88.3639, timeZone: 'Asia/Kolkata' },
  { id: 'varanasi', latitude: 25.3176, longitude: 82.9739, timeZone: 'Asia/Kolkata' },
  { id: 'kathmandu', latitude: 27.7172, longitude: 85.324, timeZone: 'Asia/Kathmandu', note: 'UTC+5:45' },
  { id: 'dubai', latitude: 25.2048, longitude: 55.2708, timeZone: 'Asia/Dubai' },
  { id: 'singapore', latitude: 1.3521, longitude: 103.8198, timeZone: 'Asia/Singapore' },
  { id: 'london', latitude: 51.5074, longitude: -0.1278, timeZone: 'Europe/London', note: 'DST' },
  { id: 'new-york', latitude: 40.7128, longitude: -74.006, timeZone: 'America/New_York', note: 'DST' },
  { id: 'san-francisco', latitude: 37.7749, longitude: -122.4194, timeZone: 'America/Los_Angeles', note: 'DST' },
  { id: 'toronto', latitude: 43.6532, longitude: -79.3832, timeZone: 'America/Toronto', note: 'DST' },
  { id: 'johannesburg', latitude: -26.2041, longitude: 28.0473, timeZone: 'Africa/Johannesburg' },
  { id: 'sydney', latitude: -33.8688, longitude: 151.2093, timeZone: 'Australia/Sydney', note: 'southern DST' },
  { id: 'reykjavik', latitude: 64.1466, longitude: -21.9426, timeZone: 'Atlantic/Reykjavik', note: 'high latitude' },
  { id: 'tromso', latitude: 69.6492, longitude: 18.9553, timeZone: 'Europe/Oslo', note: 'polar day / polar night' },
];

/**
 * Polar transition days at Tromsø (audit CALC-2): the first sunrise after the
 * polar night (2026-01-15), the start (2026-05-18) and end (2026-07-26) of the
 * midnight sun and the last sunrise before the polar night (2026-11-27), each
 * with its neighbouring dates. The Panchang's day boundaries on these dates
 * are checked against every rise and set USNO lists for them.
 */
export const POLAR_TRANSITION_LOCATION_ID = 'tromso';
export const POLAR_TRANSITION_DATES = [
  '2026-01-14',
  '2026-01-15',
  '2026-01-16',
  '2026-05-17',
  '2026-05-18',
  '2026-05-19',
  '2026-07-25',
  '2026-07-26',
  '2026-07-27',
  '2026-07-28',
  '2026-11-26',
  '2026-11-27',
  '2026-11-28',
];

/**
 * Two more polar places, for cases found when reviewing the CALC-2 and CALC-3
 * fixes. Utqiagvik: the first sunrise after the polar night (2026-01-22)
 * follows a date without one, whose Panchang must reach that sunrise.
 * Vardø: on 2026-05-14 a night of under ten minutes ends on the same civil
 * date (the midnight sun follows), so the next date has no sunrise. Not
 * reference locations for the main rise/set test.
 */
export const POLAR_EDGE_LOCATIONS: ReferenceLocation[] = [
  { id: 'utqiagvik', latitude: 71.2906, longitude: -156.7886, timeZone: 'America/Anchorage', note: 'first sunrise after the polar night' },
  { id: 'vardo', latitude: 70.3705, longitude: 31.1107, timeZone: 'Europe/Oslo', note: 'sunset and sunrise on one date before the midnight sun' },
];
export const POLAR_EDGE_DATES: Record<string, string[]> = {
  utqiagvik: ['2026-01-21', '2026-01-22', '2026-01-23'],
  vardo: ['2026-05-13', '2026-05-14', '2026-05-15', '2026-05-16'],
};

export const REFERENCE_DATES = [
  '2025-12-21',
  '2026-01-15',
  '2026-03-20',
  '2026-06-21',
  '2026-09-23',
  '2026-11-08',
  '2027-04-10',
];

export const HORIZONS_BODIES = [
  { id: 'sun', command: '10' },
  { id: 'moon', command: '301' },
  { id: 'mercury', command: '199' },
  { id: 'venus', command: '299' },
  { id: 'mars', command: '499' },
  { id: 'jupiter', command: '599' },
  { id: 'saturn', command: '699' },
  { id: 'uranus', command: '799' },
  { id: 'neptune', command: '899' },
  { id: 'pluto', command: '999' },
] as const;

/** Instants spread over 1900–2050 (birth charts need the past, planners the future). */
export const HORIZONS_INSTANTS_UTC: string[] = [
  '1900-01-01T00:00:00Z',
  '1925-06-15T06:00:00Z',
  '1947-08-14T18:30:00Z',
  ...Array.from({ length: 26 }, (_, i) => {
    const y = 1950 + i * 4;
    const month = String(1 + (y % 12)).padStart(2, '0');
    const day = String(1 + ((y * 7) % 28)).padStart(2, '0');
    const hour = String(y % 24).padStart(2, '0');
    return `${y}-${month}-${day}T${hour}:17:00Z`;
  }),
  '2050-12-31T12:00:00Z',
];

/** Hourly Sun/Moon windows used to check tithi/nakshatra/yoga transitions. */
export const HOURLY_WINDOWS = [
  { id: '2026-01', start: '2026-01-14 00:00', stop: '2026-01-21 00:00' },
  { id: '2026-05', start: '2026-05-27 00:00', stop: '2026-06-03 00:00' },
  { id: '2026-10', start: '2026-10-15 00:00', stop: '2026-10-22 00:00' },
];
