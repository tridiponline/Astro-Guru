import { trueAyanamsa, type AyanamsaSystem } from '../ayanamsa';
import { ENGINE_EPHEMERIS, tropicalLongitude } from '../ephemeris';
import {
  LUNAR_SEARCH,
  SOLAR_SEARCH,
  elongation,
  moonSidereal,
  nextMoonPhase,
  previousMoonPhase,
  sunMoonSiderealSum,
  sunSidereal,
} from '../lunar';
import { formatDms, MS_PER_DAY } from '../math';
import { nextSunrise, nextSunset, previousSunset, riseSetOnLocalDay, type GeoLocation, type RiseSetConvention } from '../riseSet';
import { segmentsInWindow } from '../search';
import { addDays, assertValidZone, endOfLocalDay, startOfLocalDay, toLocalIso, weekdayOf } from '../time';
import { choghadiya, dayParts, horas, type DayBoundaries } from './periods';
import {
  LUNAR_MONTH_KEYS,
  NAKSHATRA_KEYS,
  RASHI_KEYS,
  RITU_KEYS,
  VARA_KEYS,
  VARA_LORDS,
  YOGA_KEYS,
  karanaKey,
  nakshatraLord,
  tithiKey,
  type ChoghadiyaKey,
  type Graha,
  type KaranaKey,
  type LunarMonthKey,
  type NakshatraKey,
  type Quality,
  type RashiKey,
  type RituKey,
  type TithiKey,
  type VaraKey,
  type YogaKey,
} from './tables';
import type { PeriodKey } from './periods';

export interface PanchangOptions {
  ayanamsa?: AyanamsaSystem;
  riseSet?: RiseSetConvention;
}

export interface PanchangInput {
  /** Local civil date, YYYY-MM-DD. */
  date: string;
  location: GeoLocation;
  /** IANA time zone, e.g. "Asia/Kolkata". */
  timeZone: string;
  options?: PanchangOptions;
}

/** A Panchang limb (tithi, nakshatra, …) in force between two instants. */
export interface LimbSpan<K extends string> {
  key: K;
  /** 1-based number within its cycle (tithi 1–30, nakshatra 1–27, …). */
  number: number;
  /** ISO-8601 local time. May be before sunrise (limb began the previous day). */
  start: string;
  /** ISO-8601 local time. May be after the next sunrise. */
  end: string;
}

export interface TithiSpan extends LimbSpan<TithiKey> {
  paksha: 'shukla' | 'krishna';
  /** 1–15 within the paksha. */
  numberInPaksha: number;
}

export interface NakshatraSpan extends LimbSpan<NakshatraKey> {
  lord: Graha;
}

export interface TimedPeriod {
  key: PeriodKey;
  quality: Quality;
  start: string;
  end: string;
  note?: string;
}

export interface TimedChoghadiya {
  key: ChoghadiyaKey;
  lord: Graha;
  quality: Quality;
  part: 'day' | 'night';
  start: string;
  end: string;
}

export interface TimedHora {
  number: number;
  lord: Graha;
  part: 'day' | 'night';
  start: string;
  end: string;
}

export interface PanchangMethod {
  ayanamsa: { system: AyanamsaSystem; degrees: number; dms: string; definition: string };
  riseSet: RiseSetConvention;
  ephemeris: string;
  day: string;
  lunarMonth: string;
  samvat: string;
  ritu: string;
  ayana: string;
  notes: string[];
}

export interface Panchang {
  date: string;
  timeZone: string;
  location: GeoLocation;
  sun: { sunrise: string | null; sunset: string | null; nextSunrise: string | null };
  moon: { moonrise: string | null; moonset: string | null };
  vara: { key: VaraKey; number: number; lord: Graha };
  tithi: TithiSpan[];
  nakshatra: NakshatraSpan[];
  yoga: LimbSpan<YogaKey>[];
  karana: LimbSpan<KaranaKey>[];
  moonSign: LimbSpan<RashiKey>[];
  sunSign: LimbSpan<RashiKey>[];
  /** Moon's sidereal longitude (degrees) at the reference instant (sunrise). */
  moonLongitude: number;
  sunLongitude: number;
  nakshatraPadaAtSunrise: number;
  lunarMonth: {
    amanta: { key: LunarMonthKey; adhika: boolean };
    purnimanta: { key: LunarMonthKey; adhika: boolean };
    /** True if this lunar month contains two sankrantis (a kshaya month is skipped). */
    kshaya: boolean;
    newMoonStart: string;
    newMoonEnd: string;
  };
  samvat: { vikram: number; shaka: number };
  ritu: RituKey;
  ayana: 'uttarayana' | 'dakshinayana';
  periods: TimedPeriod[];
  choghadiya: TimedChoghadiya[];
  hora: TimedHora[];
  method: PanchangMethod;
  warnings: Array<'no-sunrise' | 'no-sunset'>;
}

const SANKRANTI_SEARCH = { stepMs: SOLAR_SEARCH.stepMs, maxMs: 40 * MS_PER_DAY };

/**
 * Compute the Panchang for a civil date at a place.
 *
 * The Hindu day runs from sunrise to the next sunrise. Each limb lists every
 * value in force during that window, with start and end instants found by
 * root-finding on the underlying angle (±0.5 s numerical tolerance).
 * Elements "at sunrise" (vara, lunar month, ritu…) use the sunrise instant.
 * Where the Sun does not rise (polar night/day) the civil day is used instead
 * and time-of-day periods are omitted (see `warnings`).
 */
export function computePanchang(input: PanchangInput): Panchang {
  const { date, location, timeZone } = input;
  assertValidZone(timeZone);
  const system = input.options?.ayanamsa ?? 'lahiri';
  const convention = input.options?.riseSet ?? 'upper-limb-refracted';
  const iso = (ms: number) => toLocalIso(ms, timeZone);

  const today = riseSetOnLocalDay('sun', date, timeZone, location, convention);
  const moonToday = riseSetOnLocalDay('moon', date, timeZone, location, convention);
  const warnings: Panchang['warnings'] = [];

  let windowStart: number;
  let windowEnd: number;
  let boundaries: DayBoundaries | null = null;
  const sunsetAfterRise = today.rise !== null ? nextSunset(location, today.rise, 1, convention) : null;
  const followingRise = today.rise !== null ? nextSunrise(location, today.rise + 60_000, 2, convention) : null;
  const prevSunset = today.rise !== null ? previousSunset(location, today.rise, 2, convention) : null;

  if (today.rise !== null && sunsetAfterRise !== null && followingRise !== null && prevSunset !== null) {
    windowStart = today.rise;
    windowEnd = followingRise;
    boundaries = {
      sunrise: today.rise,
      sunset: sunsetAfterRise,
      nextSunrise: followingRise,
      previousSunset: prevSunset,
      weekday: weekdayOf(date),
    };
  } else {
    windowStart = startOfLocalDay(date, timeZone);
    windowEnd = endOfLocalDay(date, timeZone);
    if (today.rise === null) warnings.push('no-sunrise');
    if (today.set === null) warnings.push('no-sunset');
  }
  const ref = windowStart;

  const tithi = segmentsInWindow(elongation, 12, windowStart, windowEnd, LUNAR_SEARCH).map((s) => {
    const number = s.index + 1;
    return {
      key: tithiKey(number),
      number,
      paksha: number <= 15 ? ('shukla' as const) : ('krishna' as const),
      numberInPaksha: ((number - 1) % 15) + 1,
      start: iso(s.startMs),
      end: iso(s.endMs),
    };
  });

  const moonFn = (ms: number) => moonSidereal(ms, system);
  const nakshatra = segmentsInWindow(moonFn, 360 / 27, windowStart, windowEnd, LUNAR_SEARCH).map((s) => ({
    key: NAKSHATRA_KEYS[s.index]!,
    number: s.index + 1,
    lord: nakshatraLord(s.index),
    start: iso(s.startMs),
    end: iso(s.endMs),
  }));

  const yoga = segmentsInWindow((ms) => sunMoonSiderealSum(ms, system), 360 / 27, windowStart, windowEnd, LUNAR_SEARCH).map(
    (s) => ({ key: YOGA_KEYS[s.index]!, number: s.index + 1, start: iso(s.startMs), end: iso(s.endMs) }),
  );

  const karana = segmentsInWindow(elongation, 6, windowStart, windowEnd, LUNAR_SEARCH).map((s) => ({
    key: karanaKey(s.index),
    number: s.index + 1,
    start: iso(s.startMs),
    end: iso(s.endMs),
  }));

  const moonSign = segmentsInWindow(moonFn, 30, windowStart, windowEnd, LUNAR_SEARCH).map((s) => ({
    key: RASHI_KEYS[s.index]!,
    number: s.index + 1,
    start: iso(s.startMs),
    end: iso(s.endMs),
  }));

  const sunSign = segmentsInWindow((ms) => sunSidereal(ms, system), 30, windowStart, windowEnd, SANKRANTI_SEARCH).map(
    (s) => ({ key: RASHI_KEYS[s.index]!, number: s.index + 1, start: iso(s.startMs), end: iso(s.endMs) }),
  );

  // Lunar month (amanta = new moon to new moon), named by the Sun's sidereal
  // sign at the new moon that begins it: Sun in Meena → Chaitra, etc.
  const nm1 = previousMoonPhase(0, ref);
  const nm2 = nextMoonPhase(0, ref);
  const sign1 = Math.floor(sunSidereal(nm1, system) / 30);
  const sign2 = Math.floor(sunSidereal(nm2, system) / 30);
  const amantaIndex = (sign1 + 1) % 12;
  const adhika = sign1 === sign2;
  const kshaya = (sign2 - sign1 + 12) % 12 >= 2;
  const krishna = elongation(ref) >= 180;
  // Purnimanta: the Krishna paksha of an ordinary month takes the next month's
  // name. An adhika month keeps its amanta span (Shukla then Krishna) and sits
  // between the Krishna and Shukla halves of the nija month, so both of its
  // halves keep the amanta name and the adhika flag.
  const purnimantaIndex = krishna && !adhika ? (amantaIndex + 1) % 12 : amantaIndex;

  // Samvat: years begin at Chaitra Shukla Pratipada (north-Indian, Chaitradi).
  const nmDate = new Date(nm1);
  let hinduYear = nmDate.getUTCFullYear();
  if (amantaIndex >= 9 && nmDate.getUTCMonth() <= 3) hinduYear -= 1;

  const tropicalSun = tropicalLongitude('sun', ref);
  const ayanamsaDeg = trueAyanamsa(ref, system);
  const moonLon = moonSidereal(ref, system);
  const weekday = boundaries ? boundaries.weekday : weekdayOf(date);

  const periods: TimedPeriod[] = boundaries
    ? dayParts(boundaries).map((p) => ({
        key: p.key,
        quality: p.quality,
        start: iso(p.startMs),
        end: iso(p.endMs),
        ...(p.note ? { note: p.note } : {}),
      }))
    : [];
  const chog: TimedChoghadiya[] = boundaries
    ? choghadiya(boundaries).map((c) => ({ key: c.key, lord: c.lord, quality: c.quality, part: c.part, start: iso(c.startMs), end: iso(c.endMs) }))
    : [];
  const hora: TimedHora[] = boundaries
    ? horas(boundaries).map((h) => ({ number: h.number, lord: h.lord, part: h.part, start: iso(h.startMs), end: iso(h.endMs) }))
    : [];

  return {
    date,
    timeZone,
    location,
    sun: {
      sunrise: today.rise !== null ? iso(today.rise) : null,
      sunset: boundaries ? iso(boundaries.sunset) : today.set !== null ? iso(today.set) : null,
      nextSunrise: boundaries ? iso(boundaries.nextSunrise) : null,
    },
    moon: {
      moonrise: moonToday.rise !== null ? iso(moonToday.rise) : null,
      moonset: moonToday.set !== null ? iso(moonToday.set) : null,
    },
    vara: { key: VARA_KEYS[weekday]!, number: weekday + 1, lord: VARA_LORDS[weekday]! },
    tithi,
    nakshatra,
    yoga,
    karana,
    moonSign,
    sunSign,
    moonLongitude: moonLon,
    sunLongitude: sunSidereal(ref, system),
    nakshatraPadaAtSunrise: Math.floor((moonLon % (360 / 27)) / (360 / 108)) + 1,
    lunarMonth: {
      amanta: { key: LUNAR_MONTH_KEYS[amantaIndex]!, adhika },
      purnimanta: { key: LUNAR_MONTH_KEYS[purnimantaIndex]!, adhika },
      kshaya,
      newMoonStart: iso(nm1),
      newMoonEnd: iso(nm2),
    },
    samvat: { vikram: hinduYear + 57, shaka: hinduYear - 78 },
    ritu: RITU_KEYS[Math.floor(amantaIndex / 2)]!,
    ayana: tropicalSun >= 270 || tropicalSun < 90 ? 'uttarayana' : 'dakshinayana',
    periods,
    choghadiya: chog,
    hora,
    method: {
      ayanamsa: {
        system,
        degrees: ayanamsaDeg,
        dms: formatDms(ayanamsaDeg),
        definition:
          'Lahiri (Chitrapaksha): 23°15′00.658″ on 1956-03-21 per the Indian Astronomical Ephemeris, advanced by IAU 2006 precession; true value (includes nutation)',
      },
      riseSet: convention,
      ephemeris: ENGINE_EPHEMERIS,
      day: 'Hindu day from local sunrise to the next sunrise; elements listed with start/end instants',
      lunarMonth:
        'Amanta month runs new moon to new moon and is named from the Sun’s sidereal sign at the starting new moon (Sun in Meena → Chaitra); a month without a sankranti is Adhika. Purnimanta names the Krishna paksha after the following month; an Adhika month keeps its amanta span and name in both halves, between the Krishna and Shukla halves of the nija month.',
      samvat: 'Vikram and Shaka years change at Chaitra Shukla Pratipada (Chaitradi, north-Indian reckoning)',
      ritu: 'Vedic ritu from the amanta lunar month (Chaitra–Vaishakha = Vasanta …)',
      ayana: 'Uttarayana while the Sun’s tropical longitude is 270°–90° (astronomical solstice to solstice)',
      notes: [
        'Tithi = floor((Moon − Sun) / 12°); karana = half-tithi; nakshatra = sidereal Moon / 13°20′; yoga = (sidereal Sun + sidereal Moon) / 13°20′.',
        'Rahu Kaal, Yamaganda and Gulika Kaal divide sunrise→sunset into 8 parts; muhurtas divide day or night into 15.',
        'Brahma Muhurta is the 14th of 15 muhurtas of the preceding night (previous sunset → sunrise).',
      ],
    },
    warnings,
  };
}

/** Convenience: Panchangs for consecutive civil dates. */
export function computePanchangRange(input: Omit<PanchangInput, 'date'> & { startDate: string; days: number }): Panchang[] {
  const out: Panchang[] = [];
  for (let i = 0; i < input.days; i++) {
    out.push(computePanchang({ ...input, date: addDays(input.startDate, i) }));
  }
  return out;
}
