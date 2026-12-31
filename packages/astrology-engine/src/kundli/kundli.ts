import { DateTime } from 'luxon';
import { tropicalAscendant } from '../ascendant';
import { AYANAMSA_DEFINITIONS, toSidereal, trueAyanamsa, type AyanamsaSystem } from '../ayanamsa';
import { ENGINE_EPHEMERIS, longitudeSpeed, nodeLongitude, tropicalLongitude, type NodeType, type Planet } from '../ephemeris';
import { formatDms, MS_PER_DAY, norm360 } from '../math';
import {
  GRAHAS,
  NAKSHATRA_KEYS,
  nakshatraLord,
  RASHI_KEYS,
  RASHI_LORDS,
  VIMSHOTTARI_ORDER,
  VIMSHOTTARI_YEARS,
  type Graha,
  type NakshatraKey,
  type RashiKey,
} from '../panchang/tables';
import type { GeoLocation } from '../riseSet';
import { assertValidZone, endOfLocalDay, localToUtcMs, offsetMinutes, parseCivilDate, startOfLocalDay, toLocalIso } from '../time';
import { DASHA_YEAR_DAYS, navamsaSign, type DashaYear } from './tables';

const NAKSHATRA_SPAN = 360 / 27;
const PADA_SPAN = NAKSHATRA_SPAN / 4;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export interface KundliOptions {
  ayanamsa?: AyanamsaSystem;
  /** Rahu/Ketu from the mean (default) or true (osculating) node. */
  nodeType?: NodeType;
  dashaYear?: DashaYear;
}

export interface KundliInput {
  /** Local civil date of birth at the birth place. */
  date: string;
  /** Local clock time "HH:MM" or "HH:MM:SS"; null when unknown. */
  time: string | null;
  /** How sure the time is; only changes warnings. Ignored when time is null. */
  timeAccuracy?: 'exact' | 'approximate';
  timeZone: string;
  location: GeoLocation;
  options?: KundliOptions;
}

export interface SiderealPoint {
  longitude: number;
  rashi: RashiKey;
  degreeInSign: number;
  /** Degrees, minutes, seconds within the sign. */
  dms: string;
  nakshatra: NakshatraKey;
  pada: 1 | 2 | 3 | 4;
  nakshatraLord: Graha;
  navamsa: RashiKey;
}

export interface KundliGraha extends SiderealPoint {
  graha: Graha;
  /** Degrees per day along the sidereal zodiac (negative = retrograde). */
  speed: number;
  retrograde: boolean;
  /** Whole-sign house counted from the ascendant; null without a birth time. */
  house: number | null;
}

export interface KundliHouse {
  number: number;
  rashi: RashiKey;
  lord: Graha;
  grahas: Graha[];
}

export interface DashaPeriod {
  lord: Graha;
  start: string;
  end: string;
  /** Length in dasha years. */
  years: number;
  antardashas?: DashaPeriod[];
}

export interface VimshottariDasha {
  /** Moon's nakshatra at birth and the share of it already traversed (0–1). */
  moonNakshatra: NakshatraKey;
  elapsedFraction: number;
  /** Years of the first mahadasha remaining at birth. */
  balanceYears: number;
  /** Nine mahadashas from the one running at birth (which began before birth); 120 years in all. */
  mahadashas: DashaPeriod[];
}

export const KUNDLI_WARNINGS = [
  'birth-time-unknown',
  'birth-time-approximate',
  'ascendant-sign-sensitive',
  'moon-nakshatra-sensitive',
  'nonexistent-local-time',
  'ambiguous-local-time',
  'high-latitude',
] as const;
export type KundliWarning = (typeof KUNDLI_WARNINGS)[number];

export interface Kundli {
  birth: {
    date: string;
    time: string | null;
    timeZone: string;
    /** The instant used, in UTC and in the birth zone. Unknown times use local noon. */
    utc: string;
    local: string;
    utcOffsetMinutes: number;
    timeKnown: boolean;
  };
  location: GeoLocation;
  ascendant: SiderealPoint | null;
  grahas: KundliGraha[];
  /** Whole-sign houses; null without a birth time. */
  houses: KundliHouse[] | null;
  navamsa: { ascendant: RashiKey | null; houses: KundliHouse[] | null };
  /** Whole-sign houses counted from the Moon's sign (Chandra lagna); available even without a birth time. */
  chandra: { rashi: RashiKey; houses: KundliHouse[] };
  dasha: VimshottariDasha | null;
  /** Signs and nakshatras the Moon passes through during the birth date (shown when the time is unknown). */
  moonDayRange: { rashis: RashiKey[]; nakshatras: NakshatraKey[] } | null;
  warnings: KundliWarning[];
  method: {
    ayanamsa: { system: AyanamsaSystem; degrees: number; dms: string; definition: string };
    ephemeris: string;
    nodes: NodeType;
    houses: 'whole-sign';
    navamsa: 'parashara';
    dasha: { system: 'vimshottari'; year: DashaYear; yearDays: number };
    notes: string[];
  };
}

function point(longitude: number): SiderealPoint {
  const lon = norm360(longitude);
  const signIndex = Math.floor(lon / 30);
  const nIndex = Math.min(26, Math.floor(lon / NAKSHATRA_SPAN));
  const degreeInSign = lon - signIndex * 30;
  return {
    longitude: lon,
    rashi: RASHI_KEYS[signIndex]!,
    degreeInSign,
    dms: formatDms(degreeInSign),
    nakshatra: NAKSHATRA_KEYS[nIndex]!,
    pada: (Math.min(3, Math.floor((lon - nIndex * NAKSHATRA_SPAN) / PADA_SPAN)) + 1) as 1 | 2 | 3 | 4,
    nakshatraLord: nakshatraLord(nIndex),
    navamsa: navamsaSign(lon),
  };
}

function wholeSignHouses(ascendant: RashiKey, placed: Array<{ graha: Graha; rashi: RashiKey }>): KundliHouse[] {
  const first = RASHI_KEYS.indexOf(ascendant);
  return Array.from({ length: 12 }, (_, i) => {
    const rashi = RASHI_KEYS[(first + i) % 12]!;
    return { number: i + 1, rashi, lord: RASHI_LORDS[(first + i) % 12]!, grahas: placed.filter((p) => p.rashi === rashi).map((p) => p.graha) };
  });
}

function houseOf(ascendant: RashiKey, rashi: RashiKey): number {
  return ((RASHI_KEYS.indexOf(rashi) - RASHI_KEYS.indexOf(ascendant) + 12) % 12) + 1;
}

/**
 * Vimshottari mahadashas (and antardashas) from the Moon's sidereal
 * longitude. The running mahadasha belongs to the lord of the Moon's
 * nakshatra; the share of the nakshatra still to come is the share of that
 * mahadasha remaining at birth. Antardashas start with the mahadasha lord and
 * last (mahadasha years × antardasha lord's years / 120).
 */
export function vimshottariDasha(moonLongitude: number, birthMs: number, timeZone: string, year: DashaYear = 'julian'): VimshottariDasha {
  const lon = norm360(moonLongitude);
  const nIndex = Math.min(26, Math.floor(lon / NAKSHATRA_SPAN));
  const elapsedFraction = (lon - nIndex * NAKSHATRA_SPAN) / NAKSHATRA_SPAN;
  const first = VIMSHOTTARI_ORDER.indexOf(nakshatraLord(nIndex));
  const yearMs = DASHA_YEAR_DAYS[year] * MS_PER_DAY;
  const firstYears = VIMSHOTTARI_YEARS[VIMSHOTTARI_ORDER[first]!];
  let cursor = birthMs - elapsedFraction * firstYears * yearMs;

  const mahadashas: DashaPeriod[] = [];
  for (let i = 0; i < 9; i++) {
    const lord = VIMSHOTTARI_ORDER[(first + i) % 9]!;
    const years = VIMSHOTTARI_YEARS[lord];
    const start = cursor;
    const antardashas: DashaPeriod[] = [];
    let sub = start;
    for (let j = 0; j < 9; j++) {
      const subLord = VIMSHOTTARI_ORDER[(first + i + j) % 9]!;
      const subYears = (years * VIMSHOTTARI_YEARS[subLord]) / 120;
      antardashas.push({ lord: subLord, start: toLocalIso(sub, timeZone), end: toLocalIso(sub + subYears * yearMs, timeZone), years: subYears });
      sub += subYears * yearMs;
    }
    cursor = start + years * yearMs;
    mahadashas.push({ lord, start: toLocalIso(start, timeZone), end: toLocalIso(cursor, timeZone), years, antardashas });
  }
  return {
    moonNakshatra: NAKSHATRA_KEYS[nIndex]!,
    elapsedFraction,
    balanceYears: (1 - elapsedFraction) * firstYears,
    mahadashas,
  };
}

/**
 * Local birth time to an instant. A time skipped by a daylight-saving change
 * is read with the offset in force just before the change; a time that
 * occurred twice resolves to the earlier occurrence. Both cases are flagged.
 */
function resolveLocalTime(date: string, time: string, timeZone: string): { ms: number; warning: KundliWarning | null } {
  const ms = localToUtcMs(date, time, timeZone);
  const wall = (t: number) => DateTime.fromMillis(t, { zone: timeZone }).toFormat(time.length > 5 ? 'yyyy-LL-dd HH:mm:ss' : 'yyyy-LL-dd HH:mm');
  const wanted = `${date} ${time}`;
  if (wall(ms) !== wanted) return { ms, warning: 'nonexistent-local-time' };
  const candidates = [ms];
  for (const near of [ms - 3 * 3_600_000, ms + 3 * 3_600_000]) {
    const alt = ms + (offsetMinutes(ms, timeZone) - offsetMinutes(near, timeZone)) * 60_000;
    if (alt !== ms && wall(alt) === wanted) candidates.push(alt);
  }
  return candidates.length > 1 ? { ms: Math.min(...candidates), warning: 'ambiguous-local-time' } : { ms, warning: null };
}

function siderealGraha(graha: Graha, ms: number, system: AyanamsaSystem, nodeType: NodeType): { longitude: number; speed: number } {
  const tropical =
    graha === 'rahu'
      ? (t: number) => nodeLongitude(nodeType, t)
      : graha === 'ketu'
        ? (t: number) => norm360(nodeLongitude(nodeType, t) + 180)
        : (t: number) => tropicalLongitude(graha as Planet, t);
  return { longitude: toSidereal(tropical(ms), ms, system), speed: longitudeSpeed(tropical, ms) };
}

/**
 * Birth chart (rashi chart, D1) with whole-sign houses, navamsa (D9) and
 * Vimshottari dasha. Positions are apparent geocentric longitudes minus the
 * true ayanamsa, as in the Panchang. Without a birth time the planets are
 * computed for local noon and everything that depends on the time (ascendant,
 * houses, dasha) is left out rather than guessed.
 */
export function computeKundli(input: KundliInput): Kundli {
  assertValidZone(input.timeZone);
  parseCivilDate(input.date);
  if (input.time !== null && !TIME_RE.test(input.time)) throw new RangeError('time must be HH:MM or HH:MM:SS (24-hour)');
  const { latitude, longitude } = input.location;
  if (!(latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180)) throw new RangeError('latitude/longitude out of range');
  const system = input.options?.ayanamsa ?? 'lahiri';
  const nodeType = input.options?.nodeType ?? 'mean';
  const dashaYear = input.options?.dashaYear ?? 'julian';

  const timeKnown = input.time !== null;
  const warnings: KundliWarning[] = [];
  let ms: number;
  if (input.time === null) {
    ms = localToUtcMs(input.date, '12:00', input.timeZone);
    warnings.push('birth-time-unknown');
  } else {
    const resolved = resolveLocalTime(input.date, input.time, input.timeZone);
    ms = resolved.ms;
    if (input.timeAccuracy === 'approximate') warnings.push('birth-time-approximate');
    if (resolved.warning) warnings.push(resolved.warning);
  }
  if (Math.abs(latitude) > 66) warnings.push('high-latitude');

  const ascLongitude = (t: number) => toSidereal(tropicalAscendant(t, latitude, longitude), t, system);
  const ascendant = timeKnown ? point(ascLongitude(ms)) : null;

  const grahas: KundliGraha[] = GRAHAS.map((graha) => {
    const { longitude: lon, speed } = siderealGraha(graha, ms, system, nodeType);
    const p = point(lon);
    return { graha, ...p, speed, retrograde: speed < 0, house: ascendant ? houseOf(ascendant.rashi, p.rashi) : null };
  });

  const moon = grahas.find((g) => g.graha === 'moon')!;
  if (timeKnown) {
    // Would a small error in the time change the ascendant sign or the dasha?
    const minutes = (m: number) => m * 60_000;
    if ([-10, 10].some((m) => point(ascLongitude(ms + minutes(m))).rashi !== ascendant!.rashi)) warnings.push('ascendant-sign-sensitive');
    const moonAt = (t: number) => point(siderealGraha('moon', t, system, nodeType).longitude).nakshatra;
    if ([-60, 60].some((m) => moonAt(ms + minutes(m)) !== moon.nakshatra)) warnings.push('moon-nakshatra-sensitive');
  }

  let moonDayRange: Kundli['moonDayRange'] = null;
  if (!timeKnown) {
    const from = siderealGraha('moon', startOfLocalDay(input.date, input.timeZone), system, nodeType).longitude;
    const to = siderealGraha('moon', endOfLocalDay(input.date, input.timeZone) - 1, system, nodeType).longitude;
    // The Moon always moves forward (11.8°–15.4° a day), so the day's span is [from, to].
    const span = norm360(to - from);
    const nakshatras: NakshatraKey[] = [];
    const rashis: RashiKey[] = [];
    // 1° steps cannot skip a nakshatra (13°20′) or sign (30°).
    for (let i = 0; i <= Math.ceil(span); i++) {
      const p = point(from + Math.min(i, span));
      if (!nakshatras.includes(p.nakshatra)) nakshatras.push(p.nakshatra);
      if (!rashis.includes(p.rashi)) rashis.push(p.rashi);
    }
    moonDayRange = { rashis, nakshatras };
  }

  const houses = ascendant ? wholeSignHouses(ascendant.rashi, grahas) : null;
  const d9Ascendant = ascendant ? ascendant.navamsa : null;
  const ayanamsaDeg = trueAyanamsa(ms, system);

  return {
    birth: {
      date: input.date,
      time: input.time,
      timeZone: input.timeZone,
      utc: new Date(Math.round(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z'),
      local: toLocalIso(ms, input.timeZone),
      utcOffsetMinutes: offsetMinutes(ms, input.timeZone),
      timeKnown,
    },
    location: input.location,
    ascendant,
    grahas,
    houses,
    navamsa: {
      ascendant: d9Ascendant,
      houses: d9Ascendant ? wholeSignHouses(d9Ascendant, grahas.map((g) => ({ graha: g.graha, rashi: g.navamsa }))) : null,
    },
    chandra: { rashi: moon.rashi, houses: wholeSignHouses(moon.rashi, grahas) },
    dasha: timeKnown ? vimshottariDasha(moon.longitude, ms, input.timeZone, dashaYear) : null,
    moonDayRange,
    warnings,
    method: {
      ayanamsa: { system, degrees: ayanamsaDeg, dms: formatDms(ayanamsaDeg), definition: AYANAMSA_DEFINITIONS[system].description },
      ephemeris: ENGINE_EPHEMERIS,
      nodes: nodeType,
      houses: 'whole-sign',
      navamsa: 'parashara',
      dasha: { system: 'vimshottari', year: dashaYear, yearDays: DASHA_YEAR_DAYS[dashaYear] },
      notes: [
        'Sidereal longitude = apparent geocentric tropical longitude − true ayanamsa.',
        'Ascendant: the ecliptic point rising on the eastern horizon at the birth place (true obliquity, apparent sidereal time).',
        'Houses: whole-sign; the ascendant’s sign is the 1st house.',
        'Navamsa: each sign in nine parts of 3°20′, counted per Brihat Parashara Hora Shastra.',
        'Vimshottari: 120 years in the order Ketu, Venus, Sun, Moon, Mars, Rahu, Jupiter, Saturn, Mercury; the first period is set by the Moon’s nakshatra.',
        'Birth time is converted to UTC with the IANA time-zone database’s historical offsets; a clock time repeated by a daylight-saving change is taken as its earlier occurrence.',
      ],
    },
  };
}
