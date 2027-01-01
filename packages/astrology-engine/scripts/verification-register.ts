/**
 * Calculation verification register: runs the engine on the input of every
 * verified calculation and prints docs/CALCULATION_VERIFICATION.md.
 *
 *   npm run verification:register -w @astro-guru/astrology-engine             # print to stdout
 *   npm run verification:register -w @astro-guru/astrology-engine -- --write  # rewrite the doc
 *
 * The "actual" column is engine output computed here, with the same
 * comparison code and tolerances as the tests (test/helpers/verification.ts,
 * test/helpers/pinned.ts). The script refuses to print a register in which a
 * row fails its tolerance, and test/verification-register.test.ts fails when
 * the committed document is out of date. No network access.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as A from 'astronomy-engine';
import { meanAyanamsa } from '../src/ayanamsa';
import { tropicalAscendant, tropicalMidheaven } from '../src/ascendant';
import { nutationAndObliquity, type Body } from '../src/ephemeris';
import { vimshottariDasha } from '../src/kundli/kundli';
import { navamsaSign } from '../src/kundli/tables';
import { atan2Deg, cosDeg, DEG, formatDms, sinDeg } from '../src/math';
import { computePanchang } from '../src/panchang/panchang';
import { choghadiya, dayParts, horas, type PeriodKey } from '../src/panchang/periods';
import { karanaKey, tithiKey } from '../src/panchang/tables';
import { REFERENCE_DATES, REFERENCE_LOCATIONS } from '../test/fixtures/reference-plan';
import {
  CHOGHADIYA_DAY_START,
  CHOGHADIYA_NIGHT_START,
  classicalNavamsaSign,
  clockRange,
  DUR_MUHURTAM_12H,
  GULIKA_12H,
  KSHAYA_1982_83,
  MUHURTAS_12H,
  PURNIMANTA_AROUND_ADHIKA,
  RAHU_KAAL_12H,
  syntheticDay,
  WEEKDAYS,
  YAMAGANDA_12H,
  type MonthExpectation,
} from '../test/helpers/pinned';
import { jdToMs, loadFixture, type ErrorStats } from '../test/helpers/reference';
import {
  instantOfJdTT,
  lahiriAnchorCheck,
  LIMBS,
  longitudesVsHorizons,
  meanAyanamsaVsIae,
  meanNodeVsMeeus,
  moonPhasesVsUsno,
  osculatingNodeVsHorizons,
  provenance,
  publishedAyanamsa,
  riseSetVsUsno,
  seasonsVsUsno,
  spicaSiderealLongitude,
  spicaVsPublished,
  TOLERANCE,
  transitionsVsHorizons,
  type AngleCheck,
} from '../test/helpers/verification';

export type Status = 'Independently validated' | 'Pinned' | 'Not verified';

export interface RegisterRow {
  calculation: string;
  reference: string;
  convention: string;
  input: string;
  expected: string;
  actual: string;
  tolerance: string;
  status: Status;
  /** Whether the actual value meets the expected value within tolerance (always true for 'Not verified'). */
  pass: boolean;
}

const DELHI = { latitude: 28.6139, longitude: 77.209 };
const IST = 'Asia/Kolkata';

const day = (iso: string) => iso.slice(0, 10);
const sec = (x: number) => `${x.toFixed(1)} s`;
const arcsec = (x: number, digits = 2) => `${x.toFixed(digits)}″`;
const signed = (x: number, digits = 2) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(digits)}″`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function summary(s: ErrorStats, unit: (x: number) => string): string {
  return `n = ${s.count}; max |Δ| ${unit(s.maxAbs)}, mean |Δ| ${unit(s.meanAbs)}; worst: ${s.worst ?? '—'}`;
}

function fixtureRef(file: string, name: string, endpoint: string): string {
  const p = provenance(file);
  return `${name} (${endpoint}); \`${file}\`, retrieved ${day(p.retrievedAt)}`;
}

function dms3(deg: number): string {
  // formatDms gives hundredths of an arcsecond; add a third decimal for anchor-level checks.
  const total = deg * 3600;
  const d = Math.floor(total / 3600);
  const m = Math.floor((total - d * 3600) / 60);
  const s = total - d * 3600 - m * 60;
  return `${d}°${String(m).padStart(2, '0')}′${s.toFixed(3).padStart(6, '0')}″`;
}

/** "1989-01-01 0h TT", "J2000.0" … for a Terrestrial Time Julian date. */
function jdLabel(jdTT: number): string {
  if (jdTT === 2451545.0) return 'J2000.0';
  if (jdTT === 2415020.0) return 'J1900.0';
  const iso = new Date(jdToMs(jdTT)).toISOString(); // calendar reading of the TT date
  return `${iso.slice(0, 10)} ${Number(iso.slice(11, 13))}h TT`;
}

function angleList(checks: AngleCheck[], pick: 'expected' | 'actual'): string {
  return checks
    .map((c) =>
      pick === 'expected' ? `${jdLabel(c.jdTT)}: ${formatDms(c.expectedDeg)}` : `${formatDms(c.actualDeg)} (${signed(c.deltaArcsec)})`,
    )
    .join('; ');
}

/** Deterministic PRNG (mulberry32) so the property sample is reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function monthText(e: Omit<MonthExpectation, 'kshaya'> & { kshaya?: boolean }): string {
  const name = (m: { key: string; adhika: boolean }) => `${m.adhika ? 'Adhika ' : ''}${cap(m.key)}`;
  return `${e.date} ${name(e.amanta)} / ${name(e.purnimanta)}${e.kshaya ? ' (kshaya)' : ''}`;
}

function delhiMonth(date: string): MonthExpectation {
  const m = computePanchang({ date, location: DELHI, timeZone: IST }).lunarMonth;
  return { date, amanta: m.amanta, purnimanta: m.purnimanta, kshaya: m.kshaya };
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------------------

function independentRows(): RegisterRow[] {
  const rows: RegisterRow[] = [];
  const IV: Status = 'Independently validated';
  const usnoRiseSet = fixtureRef(
    'usno-rise-set.json',
    'USNO Astronomical Applications API v4, rstt/oneday',
    'https://aa.usno.navy.mil/api/rstt/oneday',
  );
  const places = `${REFERENCE_LOCATIONS.length} places × ${REFERENCE_DATES.length} dates (${REFERENCE_DATES[0]} … ${REFERENCE_DATES.at(-1)}), incl. DST zones, UTC+5:45, Reykjavik and Tromsø`;

  for (const body of ['sun', 'moon'] as const) {
    const r = riseSetVsUsno(body);
    rows.push({
      calculation: body === 'sun' ? 'Sunrise and sunset' : 'Moonrise and moonset',
      reference: usnoRiseSet,
      convention:
        'Upper limb on a sea-level horizon with standard refraction (engine default `upper-limb-refracted`); USNO rounds to the minute (±30 s)',
      input: places,
      expected: 'USNO local time (HH:MM)',
      actual: summary(r.stats, sec),
      tolerance: `≤ ${TOLERANCE.riseSetSeconds} s`,
      status: IV,
      pass: r.stats.maxAbs <= TOLERANCE.riseSetSeconds && r.presenceMismatches.length === 0,
    });
    if (body === 'sun') {
      rows.push({
        calculation: 'Polar day and polar night (no sunrise or no sunset on a local date)',
        reference: usnoRiseSet,
        convention: 'An event is absent when the local civil date has none',
        input: places,
        expected: 'Same events absent as in USNO',
        actual: `${r.absentInBoth} absent events agree; ${r.presenceMismatches.length} mismatches`,
        tolerance: 'exact',
        status: IV,
        pass: r.presenceMismatches.length === 0 && r.absentInBoth > 0,
      });
    }
  }

  const phases = moonPhasesVsUsno();
  rows.push({
    calculation:
      'Moon phases (elongation 0°, 90°, 180°, 270°); new and full moon are the Amavasya and Purnima tithi ends, the quarters are not tithi boundaries',
    reference: fixtureRef('usno-moon-phases.json', 'USNO API v4, moon/phases/year', 'https://aa.usno.navy.mil/api/moon/phases/year'),
    convention: 'Apparent geocentric Moon − Sun longitude 0°, 90°, 180°, 270°; USNO gives UT rounded to the minute',
    input: 'Every phase 2025–2027',
    expected: 'USNO UT (HH:MM)',
    actual: summary(phases, sec),
    tolerance: `≤ ${TOLERANCE.moonPhaseSeconds} s`,
    status: IV,
    pass: phases.maxAbs <= TOLERANCE.moonPhaseSeconds,
  });

  const seasons = seasonsVsUsno();
  rows.push({
    calculation: 'Equinoxes and solstices',
    reference: fixtureRef('usno-seasons.json', 'USNO API v4, seasons', 'https://aa.usno.navy.mil/api/seasons'),
    convention: 'Apparent tropical solar longitude 0°, 90°, 180°, 270°; USNO UT rounded to the minute',
    input: '2025–2027 (12 events)',
    expected: 'USNO UT (HH:MM)',
    actual: summary(seasons, sec),
    tolerance: `≤ ${TOLERANCE.seasonSeconds} s`,
    status: IV,
    pass: seasons.maxAbs <= TOLERANCE.seasonSeconds,
  });

  const horizonsLon = fixtureRef(
    'horizons-longitudes.json',
    'NASA/JPL Horizons API, DE441, QUANTITIES=31',
    'https://ssd.jpl.nasa.gov/api/horizons.api',
  );
  for (const { body, stats } of longitudesVsHorizons()) {
    const tol = TOLERANCE.longitudeArcsec[body as Body];
    rows.push({
      calculation: `Apparent tropical longitude: ${cap(body)}`,
      reference: horizonsLon,
      convention: 'Geocentric apparent ecliptic longitude, true ecliptic and equinox of date',
      input: '30 instants 1900–2050',
      expected: 'DE441 longitude',
      actual: summary(stats, (x) => arcsec(x)),
      tolerance: `< ${tol}″`,
      status: IV,
      pass: stats.maxAbs < tol,
    });
  }

  const node = osculatingNodeVsHorizons();
  rows.push({
    calculation: 'Osculating ascending node of the Moon (true Rahu)',
    reference: fixtureRef(
      'horizons-moon-node.json',
      'NASA/JPL Horizons API, DE441, Moon osculating elements',
      'https://ssd.jpl.nasa.gov/api/horizons.api',
    ),
    convention: 'Node of the instantaneous Keplerian orbit, J2000 ecliptic and equinox (the Horizons frame for elements)',
    input: '30 instants 1900–2050',
    expected: 'DE441 OM',
    actual: summary(node, (x) => arcsec(x)),
    tolerance: `< ${TOLERANCE.osculatingNodeArcsec}″`,
    status: IV,
    pass: node.maxAbs < TOLERANCE.osculatingNodeArcsec,
  });

  const transitions = transitionsVsHorizons();
  const hourly = fixtureRef(
    'horizons-hourly.json',
    'NASA/JPL Horizons API, DE441, hourly Sun and Moon',
    'https://ssd.jpl.nasa.gov/api/horizons.api',
  );
  const limbConvention = {
    tithi:
      'Tithi = 12° steps of Moon − Sun; JPL longitudes interpolated from hourly samples; angle error converted to time with the JPL rate',
    karana: 'Karana = 6° steps of Moon − Sun; as for tithi',
    nakshatra:
      'Nakshatra = 13°20′ steps of the sidereal Moon; the engine’s Lahiri ayanamsa is applied to the JPL longitude, so this checks lunar motion and root finding, not the ayanamsa',
    yoga: 'Yoga = 13°20′ steps of sidereal Sun + Moon; engine ayanamsa applied as for nakshatra',
  } as const;
  for (const limb of LIMBS) {
    const s = transitions[limb];
    rows.push({
      calculation: `${cap(limb)} end instants`,
      reference: hourly,
      convention: limbConvention[limb],
      input: 'Every boundary in the New Delhi Panchangs inside three 7-day windows (Jan, May–Jun and Oct 2026)',
      expected: 'DE441 angle on the boundary',
      actual: summary(s, sec),
      tolerance: `≤ ${TOLERANCE.transitionSeconds} s`,
      status: IV,
      pass: s.maxAbs <= TOLERANCE.transitionSeconds && s.count > 5,
    });
  }

  return rows;
}

// ---------------------------------------------------------------------------

function pinnedRows(): RegisterRow[] {
  const rows: RegisterRow[] = [];
  const P: Status = 'Pinned';

  // Checked against a published value that is not a USNO / JPL Horizons
  // fixture, so pinned under this register's definition of the statuses.
  const meeus = meanNodeVsMeeus();
  rows.push({
    calculation: 'Mean ascending node of the Moon (mean Rahu)',
    reference:
      'Meeus, *Astronomical Algorithms*, 2nd ed. (1998), Example 22.a (a published worked example, not a USNO / JPL fixture); value stored in `test/kundli.test.ts`',
    convention: 'Mean node without nutation (engine adds Δψ for the true equinox of date); TD − UT = 55.2 s',
    input: '1987-04-10 0h TD',
    expected: `Ω = ${meeus.expectedDeg.toFixed(4)}°`,
    actual: `${meeus.actualDeg.toFixed(6)}° (Δ ${meeus.deltaDeg >= 0 ? '+' : '−'}${Math.abs(meeus.deltaDeg).toFixed(6)}°)`,
    tolerance: `< ${TOLERANCE.meanNodeDeg}°`,
    status: P,
    pass: Math.abs(meeus.deltaDeg) < TOLERANCE.meanNodeDeg,
  });

  const pub = publishedAyanamsa();
  const anchor = lahiriAnchorCheck();
  rows.push({
    calculation: 'Lahiri ayanamsa anchor',
    reference: `Definition: IAE 1989 p. 556 footnote (value used from 1985), as quoted in the Swiss Ephemeris documentation §2.8.5 (${pub.url}); \`published-ayanamsa.json\`, retrieved ${pub.retrievedAt}; \`test/ayanamsa.test.ts\``,
    convention: 'True ayanamsa (includes nutation in longitude); engine nutation IAU 2000B',
    input: '1956-03-21 0h TT (JD 2435553.5)',
    expected: dms3(anchor.expectedDeg),
    actual: `${dms3(anchor.actualDeg)} (${signed(anchor.deltaArcsec, 3)})`,
    tolerance: `< ${TOLERANCE.lahiriAnchorArcsec}″`,
    status: P,
    pass: Math.abs(anchor.deltaArcsec) < TOLERANCE.lahiriAnchorArcsec,
  });

  const j2000 = meanAyanamsa(instantOfJdTT(2451545.0));
  rows.push({
    calculation: 'Lahiri mean ayanamsa at J2000.0',
    reference:
      'Engine definition (anchor + IAU 2006 general precession); `test/ayanamsa.test.ts`. IAE 2019 prints 23°51′25.53″ with IAU 1976 precession (next row)',
    convention: 'Mean ayanamsa',
    input: 'JD 2451545.0 TT',
    expected: '23.857056° (23°51′25.40″)',
    actual: `${j2000.toFixed(9)}° (${formatDms(j2000)})`,
    tolerance: '< 0.01″',
    status: P,
    pass: Math.abs(j2000 - 23.857056) * 3600 < 0.01,
  });

  const iae = meanAyanamsaVsIae();
  rows.push({
    calculation: 'Lahiri mean ayanamsa vs printed IAE values',
    reference: `Indian Astronomical Ephemeris 1989 p. 512 and 2019 p. 429, as quoted in the Swiss Ephemeris documentation, Appendix E (${pub.url}); \`published-ayanamsa.json\`, retrieved ${pub.retrievedAt}. Secondary transcription (the printed IAE was not available), not a USNO / JPL fixture; \`test/ayanamsa.test.ts\``,
    convention:
      'Mean ayanamsa (no nutation). Engine: IAE anchor advanced by IAU 2006 precession; IAE: IAU 1976 precession, whose rate is 0.30″/century higher. The 1950.0 value is excluded (carried over from the pre-1985 definition; reason in the fixture)',
    input: 'IAE epochs 1989.0 and 1990.0 (read as 1 Jan 0h TT) and 1 Jan 12h TT of 2000, 2019 and 2020',
    expected: angleList(iae, 'expected'),
    actual: angleList(iae, 'actual'),
    tolerance: `< ${TOLERANCE.iaeMeanAyanamsaArcsec}″`,
    status: P,
    pass: iae.length === 5 && iae.every((c) => Math.abs(c.deltaArcsec) < TOLERANCE.iaeMeanAyanamsaArcsec),
  });

  const spica = spicaVsPublished();
  // The apparent position moves with annual aberration through the year, so a
  // value quoted for "2000" with no instant constrains the engine only weakly.
  let apparentMin = Infinity;
  let apparentMax = -Infinity;
  for (let d = 0; d < 366; d++) {
    const lon = spicaSiderealLongitude(Date.UTC(2000, 0, 1) + d * 86_400_000, true);
    apparentMin = Math.min(apparentMin, lon);
    apparentMax = Math.max(apparentMax, lon);
  }
  rows.push({
    calculation: 'Sidereal longitude of Spica (Chitra) under Lahiri',
    reference: `Swiss Ephemeris documentation §2.8.5 (${pub.url}), retrieved ${pub.retrievedAt}; star position: Hipparcos new reduction, van Leeuwen (2007), HIP 65474; \`published-ayanamsa.json\`; \`test/ayanamsa.test.ts\`. A consistency check, not an independent validation: see Convention`,
    convention:
      'Catalogue position moved by proper motion, precessed and nutated to the true equinox of date (astronomy-engine), minus the true ayanamsa. The source states neither convention nor instant; each value is read the way that reproduces it: the true position (no annual aberration) for 179°59′04″ and 179°59′08″, the apparent position (with aberration) at J2000.0 for 179°58′58″',
    input: spica.map((c) => `${jdLabel(c.jdTT)}${c.annualAberration ? ' apparent' : ' true'}`).join('; '),
    expected: angleList(spica, 'expected'),
    actual: `${angleList(spica, 'actual')}. Under the other reading (true ↔ apparent): ${spica.map((c) => signed(c.oppositeReadingDeltaArcsec)).join('; ')}. Apparent position during 2000: ${formatDms(apparentMin)} to ${formatDms(apparentMax)}`,
    tolerance: `< ${TOLERANCE.spicaArcsec}″ (source gives whole arcseconds)`,
    status: P,
    pass: spica.length === 3 && spica.every((c) => Math.abs(c.deltaArcsec) < TOLERANCE.spicaArcsec),
  });

  const jan15 = computePanchang({ date: '2026-01-15', location: DELHI, timeZone: IST });
  const ay = jan15.method.ayanamsa.degrees;
  const ayExpected = 24 + 13 / 60 + 21.16 / 3600;
  rows.push({
    calculation: 'True ayanamsa shown in the Panchang method block',
    reference: 'Engine value; `test/panchang.test.ts` (narrowed from a 3′ band, audit CALC-6)',
    convention: 'True ayanamsa = mean (as above) + IAU 2000B nutation in longitude, at sunrise',
    input: `New Delhi, sunrise ${jan15.sun.sunrise}`,
    expected: '24°13′21.16″',
    actual: `${jan15.method.ayanamsa.dms} (${signed((ay - ayExpected) * 3600)})`,
    tolerance: '< 1″',
    status: P,
    pass: Math.abs(ay - ayExpected) * 3600 < 1,
  });

  const synth = 'Synthetic day: sunrise 06:00, sunset 18:00, next sunrise 06:00';
  // clockRange prints seconds for any instant off a whole minute, so a match with "HH:MM" is exact.
  const EXACT_TIME = 'exact (to the millisecond)';
  const byWeekday = (key: PeriodKey) =>
    WEEKDAYS.map((w, i) =>
      dayParts(syntheticDay(i))
        .filter((p) => p.key === key)
        .map(clockRange),
    );
  const weekdayText = (lists: string[][]) => lists.map((l, i) => `${WEEKDAYS[i]} ${l.join(', ')}`).join(' · ');
  const tablePeriods: Array<[PeriodKey, string, string[][], string]> = [
    ['rahu-kaal', 'Rahu Kaal', RAHU_KAAL_12H.map((x) => [x]), '`RAHU_KAAL_PART` (8, 2, 7, 5, 6, 4, 3)'],
    ['yamaganda', 'Yamaganda', YAMAGANDA_12H.map((x) => [x]), '`YAMAGANDA_PART` (5, 4, 3, 2, 1, 7, 6)'],
    ['gulika-kaal', 'Gulika Kaal', GULIKA_12H.map((x) => [x]), '`GULIKA_PART` (7, 6, 5, 4, 3, 2, 1)'],
  ];
  for (const [key, name, expected, table] of tablePeriods) {
    const actual = byWeekday(key);
    rows.push({
      calculation: name,
      reference: `Weekday table ${table} in \`src/panchang/tables.ts\`; source note uncited (“standard South-Indian kalam table”, no edition); \`test/panchang.test.ts\``,
      convention: 'Sunrise→sunset in 8 equal parts; the weekday selects the part (Sunday first)',
      input: synth,
      expected: weekdayText(expected),
      actual: weekdayText(actual),
      tolerance: EXACT_TIME,
      status: P,
      pass: sameJson(actual, expected),
    });
  }

  const dur = byWeekday('dur-muhurtam');
  rows.push({
    calculation: 'Dur Muhurtam',
    reference:
      '`DUR_MUHURTAM` in `src/panchang/tables.ts`; source note uncited (“Muhurta Chintamani tradition as reproduced by modern Drik-style almanacs”, no edition or verse). The clock times agree with the weekday list commonly printed by Drik-style almanacs, which could not be fetched from a citable source here',
    convention: 'Day muhurta = 1/15 of sunrise→sunset, night muhurta = 1/15 of sunset→sunrise (48 min each here)',
    input: synth,
    expected: weekdayText(DUR_MUHURTAM_12H),
    actual: weekdayText(dur),
    tolerance: EXACT_TIME,
    status: P,
    pass: sameJson(dur, DUR_MUHURTAM_12H),
  });

  const muhurtaKeys = Object.keys(MUHURTAS_12H) as Array<keyof typeof MUHURTAS_12H>;
  const muhurtaActual = muhurtaKeys.map((k) => {
    const ranges = new Set(
      WEEKDAYS.map((_, i) =>
        dayParts(syntheticDay(i))
          .filter((p) => p.key === k)
          .map(clockRange)
          .join(', '),
      ),
    );
    return `${k.replace('-muhurta', '')} ${[...ranges].join(' / ')}`;
  });
  rows.push({
    calculation: 'Abhijit, Vijaya, Nishita and Brahma muhurtas',
    reference:
      '`src/panchang/periods.ts`: 8th and 11th day muhurta, 8th night muhurta, 14th muhurta of the previous night; `test/panchang.test.ts`',
    convention: 'Muhurta = 1/15 of day or night; same every weekday (Abhijit carries a “not observed on Wednesday” note)',
    input: `${synth} (all 7 weekdays)`,
    expected: muhurtaKeys.map((k) => `${k.replace('-muhurta', '')} ${MUHURTAS_12H[k]}`).join(' · '),
    actual: muhurtaActual.join(' · '),
    tolerance: EXACT_TIME,
    status: P,
    pass: muhurtaKeys.every((k, i) => muhurtaActual[i] === `${k.replace('-muhurta', '')} ${MUHURTAS_12H[k]}`),
  });

  const chogDay = WEEKDAYS.map((_, i) => choghadiya(syntheticDay(i))[0]!.key);
  const chogNight = WEEKDAYS.map((_, i) => choghadiya(syntheticDay(i))[8]!.key);
  const startText = (keys: string[]) => keys.map((k, i) => `${WEEKDAYS[i]}: ${cap(k)}`).join(', ');
  rows.push({
    calculation: 'Choghadiya',
    reference: '`CHOGHADIYA_BY_GRAHA` and the sequence rule in `src/panchang/tables.ts`; no source citation; `test/panchang.test.ts`',
    convention: 'Day and night each in 8 equal parts; day starts with the weekday lord, night with the lord of the weekday four days later',
    input: synth,
    expected: `First day part: ${startText(CHOGHADIYA_DAY_START)}. First night part: ${startText(CHOGHADIYA_NIGHT_START)}`,
    actual: `First day part: ${startText(chogDay)}. First night part: ${startText(chogNight)}`,
    tolerance: 'exact',
    status: P,
    pass: sameJson(chogDay, CHOGHADIYA_DAY_START) && sameJson(chogNight, CHOGHADIYA_NIGHT_START),
  });

  const horaLords = WEEKDAYS.map((_, i) => horas(syntheticDay(i))[0]!.lord);
  const weekdayLords = ['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn'];
  rows.push({
    calculation: 'Hora (planetary hours)',
    reference: '`HORA_ORDER` (descending geocentric period, the Chaldean order) in `src/panchang/tables.ts`; `test/panchang.test.ts`',
    convention: '12 equal day and 12 equal night parts; the first hora after sunrise belongs to the weekday lord',
    input: synth,
    expected: `First hora: ${startText(weekdayLords)}`,
    actual: `First hora: ${startText(horaLords)}`,
    tolerance: 'exact',
    status: P,
    pass: sameJson(horaLords, weekdayLords),
  });

  const tithiNums = [1, 15, 16, 26, 30];
  const karanaIdx = [0, 1, 7, 8, 56, 57, 58, 59];
  const tithiExpected = ['pratipada', 'purnima', 'pratipada', 'ekadashi', 'amavasya'];
  const karanaExpected = ['kimstughna', 'bava', 'vishti', 'bava', 'vishti', 'shakuni', 'chatushpada', 'naga'];
  const tithiActual = tithiNums.map(tithiKey);
  const karanaActual = karanaIdx.map(karanaKey);
  rows.push({
    calculation: 'Tithi and karana names',
    reference:
      '`tithiKey`, `karanaKey` in `src/panchang/tables.ts` (fixed karanas Kimstughna, Shakuni, Chatushpada, Naga); `test/panchang.test.ts`',
    convention: 'Tithi 1–30; karana = half-tithi 0–59',
    input: `Tithi ${tithiNums.join(', ')}; karana ${karanaIdx.join(', ')}`,
    expected: `${tithiExpected.join(', ')}; ${karanaExpected.join(', ')}`,
    actual: `${tithiActual.join(', ')}; ${karanaActual.join(', ')}`,
    tolerance: 'exact',
    status: P,
    pass: sameJson(tithiActual, tithiExpected) && sameJson(karanaActual, karanaExpected),
  });

  const purnimanta = PURNIMANTA_AROUND_ADHIKA.map((e) => ({ expected: e, actual: delhiMonth(e.date) }));
  const purnimantaShown = purnimanta.filter((x) =>
    ['2023-08-02', '2023-08-17', '2023-09-01', '2026-06-10', '2026-07-05'].includes(x.expected.date),
  );
  rows.push({
    calculation: 'Lunar month (amanta / purnimanta) around adhika months',
    reference:
      'Published purnimanta order (Sawan 2023 = 4 Jul – 31 Aug with Adhika Shravana 18 Jul – 16 Aug), restated in `test/helpers/pinned.ts`; not a stored almanac fixture; `test/panchang.test.ts`',
    convention:
      'Amanta month named from the Sun’s sidereal sign at the starting new moon; a month without a sankranti is adhika; purnimanta keeps the adhika span (audit CALC-1)',
    input: `New Delhi, ${purnimanta.length} dates in 2023 and 2026 (5 shown)`,
    expected: purnimantaShown.map((x) => monthText(x.expected)).join('; '),
    actual: `${purnimantaShown.map((x) => monthText(x.actual)).join('; ')}; ${purnimanta.filter((x) => sameJson({ ...x.expected }, { date: x.actual.date, amanta: x.actual.amanta, purnimanta: x.actual.purnimanta })).length} of ${purnimanta.length} dates match`,
    tolerance: 'exact',
    status: P,
    pass: purnimanta.every((x) => sameJson(x.expected, { date: x.actual.date, amanta: x.actual.amanta, purnimanta: x.actual.purnimanta })),
  });

  const kshaya = KSHAYA_1982_83.map((e) => ({ expected: e, actual: delhiMonth(e.date) }));
  rows.push({
    calculation: 'Kshaya month 1982–83',
    reference:
      'Engine-pinned only; not checked against a printed 1982–83 almanac. Wikipedia’s “Hindu calendar” article does not corroborate the naming: it says Magha did not occur in 1982–83, but for the same configuration in 1 BCE (no new moon between the Makara and Kumbha sankrantis, citing Underhill 1991) it says Pausha was dropped. `test/panchang.test.ts`',
    convention:
      'A new-moon-to-new-moon month that contains two sankrantis is kshaya; it keeps the name from the Sun’s sign at its starting new moon',
    input: `New Delhi, ${kshaya.map((k) => k.expected.date).join(', ')}`,
    expected: kshaya.map((k) => monthText(k.expected)).join('; '),
    actual: kshaya.map((k) => monthText(k.actual)).join('; '),
    tolerance: 'exact',
    status: P,
    pass: kshaya.every((k) => sameJson(k.expected, k.actual)),
  });

  const before = computePanchang({ date: '2026-03-18', location: DELHI, timeZone: IST });
  const after = computePanchang({ date: '2026-03-20', location: DELHI, timeZone: IST });
  const samvatText = (p: typeof before) => `${p.date}: ${cap(p.lunarMonth.amanta.key)}, VS ${p.samvat.vikram} / Shaka ${p.samvat.shaka}`;
  rows.push({
    calculation: 'Vikram and Shaka samvat change',
    reference: 'Engine-pinned; `test/panchang.test.ts` (2026-03-19 is not asserted: audit CALC-9)',
    convention: 'Year follows the amanta month at sunrise (Chaitradi)',
    input: 'New Delhi, 2026-03-18 and 2026-03-20',
    expected: '2026-03-18: Phalguna, VS 2082 / Shaka 1947; 2026-03-20: Chaitra, VS 2083 / Shaka 1948',
    actual: `${samvatText(before)}; ${samvatText(after)}`,
    tolerance: 'exact',
    status: P,
    pass: before.samvat.vikram === 2082 && before.samvat.shaka === 1947 && after.samvat.vikram === 2083 && after.samvat.shaka === 1948,
  });

  const makara = computePanchang({ date: '2026-01-14', location: DELHI, timeZone: IST }).sunSign;
  rows.push({
    calculation: 'Makara Sankranti 2026',
    reference: 'Engine-pinned (date only); `test/panchang.test.ts`',
    convention: 'Sun’s sidereal (Lahiri) longitude reaches 270°; 1′ of ayanamsa moves it by about 24 min',
    input: 'New Delhi, 2026-01-14',
    expected: 'Sun enters Makara on 2026-01-14',
    actual: `${makara.map((s) => cap(s.key)).join(' → ')}; Makara from ${makara[1]?.start ?? '—'}`,
    tolerance: 'same civil date',
    status: P,
    pass: makara.length === 2 && makara[1]!.key === 'makara' && makara[1]!.start.startsWith('2026-01-14'),
  });

  let padas = 0;
  let agree = 0;
  for (let i = 0; i < 108; i++) {
    for (const offset of [0.001, 1.5, 3.33]) {
      const lon = i * (10 / 3) + offset;
      padas++;
      if (navamsaSign(lon) === classicalNavamsaSign(lon)) agree++;
    }
  }
  rows.push({
    calculation: 'Navamsa (D9) sign',
    reference: 'Classical counting rule (Brihat Parashara Hora Shastra), restated in `test/helpers/pinned.ts`; `test/kundli.test.ts`',
    convention: 'Movable signs count from themselves, fixed from the 9th, dual from the 5th',
    input: '108 padas × 3 offsets',
    expected: 'Classical sign for every sample',
    actual: `${agree} of ${padas} agree`,
    tolerance: 'exact',
    status: P,
    pass: agree === padas,
  });

  const dasha = vimshottariDasha(40 + 20 / 3, Date.UTC(2000, 0, 1, 6, 30), 'UTC');
  const dashaYears = dasha.mahadashas.reduce((s, m) => s + m.years, 0);
  rows.push({
    calculation: 'Vimshottari dasha',
    reference: '`VIMSHOTTARI_ORDER` and `VIMSHOTTARI_YEARS` in `src/panchang/tables.ts`; `test/kundli.test.ts`',
    convention: 'First lord from the Moon’s nakshatra, balance = unused share of it; 120-year cycle',
    input: 'Moon at 46°40′ (middle of Rohini)',
    expected: 'Moon, Mars, Rahu, Jupiter, Saturn, Mercury, Ketu, Venus, Sun; balance 5 years; total 120 years',
    actual: `${dasha.mahadashas.map((m) => cap(m.lord)).join(', ')}; balance ${dasha.balanceYears.toFixed(6)} years; total ${dashaYears} years`,
    tolerance: 'exact (balance to 1e-9 years)',
    status: P,
    pass:
      dasha.mahadashas.map((m) => m.lord).join() === 'moon,mars,rahu,jupiter,saturn,mercury,ketu,venus,sun' &&
      Math.abs(dasha.balanceYears - 5) < 1e-9 &&
      dashaYears === 120,
  });

  // Ascendant property sample (seeded): the same check as test/kundli.test.ts.
  const rand = mulberry32(20261231);
  let maxAlt = 0;
  let minAz = 360;
  let maxAz = 0;
  let maxMc = 0;
  const horizonOf = (lambda: number, ms: number, lat: number, lon: number) => {
    const eps = nutationAndObliquity(ms).trueObliquity;
    const ra = (atan2Deg(sinDeg(lambda) * cosDeg(eps), cosDeg(lambda)) + 360) % 360;
    const dec = Math.asin(sinDeg(eps) * sinDeg(lambda)) / DEG;
    return A.Horizon(new Date(ms), new A.Observer(lat, lon, 0), ra / 15, dec);
  };
  const t0 = Date.UTC(1900, 0, 1);
  const t1 = Date.UTC(2100, 0, 1);
  for (let i = 0; i < 300; i++) {
    const ms = Math.floor(t0 + rand() * (t1 - t0));
    const lat = -60 + rand() * 120;
    const lon = -180 + rand() * 360;
    const asc = horizonOf(tropicalAscendant(ms, lat, lon), ms, lat, lon);
    maxAlt = Math.max(maxAlt, Math.abs(asc.altitude));
    minAz = Math.min(minAz, asc.azimuth);
    maxAz = Math.max(maxAz, asc.azimuth);
    const mc = horizonOf(tropicalMidheaven(ms, lon), ms, lat, lon);
    maxMc = Math.max(maxMc, Math.abs(Math.sin(mc.azimuth * DEG)));
  }
  rows.push({
    calculation: 'Ascendant and midheaven',
    reference: 'Property check only (no independent reference): astronomy-engine’s own horizon transform; `test/kundli.test.ts`',
    convention: 'Ascendant = rising point of the ecliptic on the eastern horizon; MC on the meridian',
    input: '300 seeded random instants 1900–2100, latitudes ±60°',
    expected: 'Ascendant altitude 0 and azimuth 0°–180°; MC azimuth 0° or 180°',
    actual: `max |altitude| ${maxAlt.toExponential(1)}°; azimuth ${minAz.toFixed(1)}°–${maxAz.toFixed(1)}°; max |sin MC azimuth| ${maxMc.toExponential(1)}`,
    tolerance: '< 0.0001',
    status: P,
    pass: maxAlt < 1e-4 && minAz > 0 && maxAz < 180 && maxMc < 1e-4,
  });

  return rows;
}

// ---------------------------------------------------------------------------

function notVerifiedRows(): RegisterRow[] {
  const NV: Status = 'Not verified';
  const row = (calculation: string, reference: string, convention: string, input: string): RegisterRow => ({
    calculation,
    reference,
    convention,
    input,
    expected: '—',
    actual: '— (not compared)',
    tolerance: '—',
    status: NV,
    pass: true,
  });
  return [
    row(
      'Ascendant above the polar circles',
      'None. Audit CALC-4 found the setting point returned for about 1 instant in 6 at 69.65° N',
      'Ascendant formula without a polar-circle convention',
      '|latitude| > 66.5° (the property check covers ±60° only)',
    ),
    row(
      'Positions before 1900 or after 2050',
      'None. JPL fixtures span 1900–2050 (audit CALC-10)',
      'Same ephemeris (astronomy-engine VSOP87 / NAO ILE) and ΔT extrapolation',
      'Birth dates 1800–1899 and planner dates after 2050',
    ),
    row(
      'Daily periods and next sunrise on polar transition days',
      'None. Audit CALC-2 found the periods dropped without a warning',
      'Sunrise-to-sunrise day with civil-day fallback',
      'Above about 66.5°, days near the start and end of polar day and night',
    ),
    row(
      'Local time before standard time (LMT, Bombay Time, Calcutta Time)',
      'None. Audit CALC-5: only the tzdb offset is used',
      'IANA time zone database offsets',
      'Births in South Asia before about 1956, and anywhere before 1906',
    ),
    row(
      'Observance decisions within seconds of sunrise (udaya tithi)',
      'None. Audit CALC-8: margins can be smaller than the error budget',
      'Tithi at sunrise (upper limb, refracted)',
      'Days whose tithi boundary is within about 2 minutes of sunrise',
    ),
    row(
      'Samvat start in an Adhika Chaitra year',
      'None. Audit MISS-2: rule not cited',
      'Year follows the amanta month at sunrise',
      'Adhika Chaitra 2029',
    ),
  ];
}

export function buildRows(): RegisterRow[] {
  return [...independentRows(), ...pinnedRows(), ...notVerifiedRows()];
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

export function renderRegister(rows: RegisterRow[] = buildRows()): string {
  const failures = rows.filter((r) => !r.pass);
  if (failures.length > 0) {
    throw new Error(
      `Verification register: ${failures.length} row(s) outside tolerance:\n${failures.map((f) => `- ${f.calculation}: ${f.actual}`).join('\n')}`,
    );
  }
  const fixtures = [
    'usno-rise-set.json',
    'usno-moon-phases.json',
    'usno-seasons.json',
    'horizons-longitudes.json',
    'horizons-hourly.json',
    'horizons-moon-node.json',
    'published-ayanamsa.json',
  ].map(provenance);
  const iae = loadFixture<{ excludedMeanAyanamsa: Array<{ citedAs: string; reason: string }> }>(
    'published-ayanamsa.json',
  ).excludedMeanAyanamsa;
  const count = (s: Status) => rows.filter((r) => r.status === s).length;

  const lines: string[] = [
    '# Calculation verification register',
    '',
    '<!-- Generated by `npm run verification:register -w @astro-guru/astrology-engine -- --write`. Do not edit by hand: test/verification-register.test.ts fails when this file differs from the engine output. -->',
    '',
    'One row per calculation Astro Guru verifies. The **Actual** column is engine output, computed by',
    '`packages/astrology-engine/scripts/verification-register.ts` with the same comparison code and',
    'tolerances as the tests (`test/helpers/verification.ts`, `test/helpers/pinned.ts`). Fixture sets',
    'are summarised by their maximum and mean absolute error rather than listed case by case; method',
    'and error budget are explained in [ACCURACY.md](ACCURACY.md).',
    '',
    '**Scope.** This register covers astronomical computation and the faithful implementation of',
    'documented traditional rules. It does not claim, and nothing here shows, that astrology has',
    'scientific validity.',
    '',
    '**Status**',
    '',
    '- **Independently validated**: compared with a committed USNO or JPL Horizons fixture',
    '  (`usno-*.json`, `horizons-*.json`, with request URL and retrieval date) and within tolerance.',
    '- **Pinned**: engine output or a definitional value pinned by a test, with no USNO / JPL Horizons',
    '  fixture behind it. This includes rows checked against a published value that is not such a',
    '  fixture (the Meeus worked example, IAE ayanamsa values quoted by the Swiss Ephemeris',
    '  documentation, Spica under Lahiri) and the expected values of traditional tables. A pinned row',
    '  shows the encoding is stable and matches the stated value or rule, not that the rule is the',
    '  right one.',
    '- **Not verified**: computed by the engine but not compared with anything. Listed so it is not',
    '  mistaken for verified.',
    '',
    `Rows: ${count('Independently validated')} independently validated, ${count('Pinned')} pinned, ${count('Not verified')} not verified.`,
    '',
    '| # | Calculation | Reference source | Convention | Input | Expected | Actual (engine) | Tolerance | Status |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (r, i) =>
        `| ${i + 1} | ${cell(r.calculation)} | ${cell(r.reference)} | ${cell(r.convention)} | ${cell(r.input)} | ${cell(r.expected)} | ${cell(r.actual)} | ${cell(r.tolerance)} | ${r.status} |`,
    ),
    '',
    '## Fixtures',
    '',
    'All fixtures live in `packages/astrology-engine/test/fixtures/reference/`. Tests never use the',
    'network; `npm run fixtures:refresh` re-downloads the USNO and JPL files. `published-ayanamsa.json`',
    'was transcribed by hand and is not refreshed by that script.',
    '',
    '| Fixture | Source | Retrieved |',
    '| --- | --- | --- |',
    ...fixtures.map((f) => `| \`${f.file}\` | ${cell(f.source)} | ${f.retrievedAt} |`),
    '',
    '## Excluded reference values',
    '',
    ...iae.map((e) => `- ${e.citedAs}: ${e.reason}`),
    '',
  ];
  return lines.join('\n');
}

export const REGISTER_PATH = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..', 'docs', 'CALCULATION_VERIFICATION.md');

const invokedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const text = renderRegister();
  if (process.argv.includes('--write')) {
    writeFileSync(REGISTER_PATH, text);
    console.error(`Wrote ${REGISTER_PATH}`);
  } else {
    process.stdout.write(text);
  }
}
