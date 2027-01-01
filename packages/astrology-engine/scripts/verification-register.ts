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
import { isDeepStrictEqual } from 'node:util';
import { meanAyanamsa } from '../src/ayanamsa';
import { type Body } from '../src/ephemeris';
import { vimshottariDasha } from '../src/kundli/kundli';
import { navamsaSign } from '../src/kundli/tables';
import { formatDms } from '../src/math';
import { computePanchang } from '../src/panchang/panchang';
import { choghadiya, dayParts, horas, type PeriodKey } from '../src/panchang/periods';
import { karanaKey, tithiKey } from '../src/panchang/tables';
import { UDAYA_TITHI_BUDGET_SECONDS } from '../src/panchang/udaya';
import { addDays, localDateOf } from '../src/time';
import { nextSunSiderealCrossing } from '../src/lunar';
import { POLAR_EDGE_DATES, POLAR_EDGE_LOCATIONS, REFERENCE_DATES, REFERENCE_LOCATIONS } from '../test/fixtures/reference-plan';
import {
  BRAHMA_IN_SPAN,
  brahmaInSpanDelhi,
  brahmaInSpanVardo,
  CHOGHADIYA_DAY_START,
  CHOGHADIYA_NIGHT_START,
  classicalNavamsaSign,
  clockRange,
  creditedBrahma,
  DUR_MUHURTAM_12H,
  GULIKA_12H,
  HISTORICAL_LOCAL_TIME_CASES,
  historicalLocalTimeMismatches,
  KSHAYA_1982_83,
  KSHAYA_PRATIPADA_2026,
  kshayaPratipadaFacts,
  MUHURTAS_12H,
  navamsaCaseCheck,
  NAVAMSA_SENSITIVITY,
  navamsaWarningScan,
  NEAR_BOUNDARY_CASES,
  NEAR_BOUNDARY_SCAN,
  nearBoundaryCaseCheck,
  nearBoundaryScan,
  PURNIMANTA_AROUND_ADHIKA,
  RAHU_KAAL_12H,
  syntheticDay,
  WEEKDAYS,
  YAMAGANDA_12H,
  type MonthExpectation,
  type PinnedFlag,
} from '../test/helpers/pinned';
import { jdToMs, loadFixture, type ErrorStats, type UsnoSeasonsFixture } from '../test/helpers/reference';
import {
  ASCENDANT_SAMPLE,
  ascendantOnHorizon,
  instantOfJdTT,
  lahiriAnchorCheck,
  LIMBS,
  longitudesVsHorizons,
  meanAyanamsaVsIae,
  meanNodeVsMeeus,
  moonPhasesVsUsno,
  osculatingNodeVsHorizons,
  polarAscendantCheck,
  POLAR_EDGE_BOUNDARIES,
  POLAR_EDGE_CASES,
  polarEdgesVsUsno,
  polarTransitionPlace,
  POLAR_TRANSITION_BOUNDARIES,
  POLAR_TRANSITION_CASES,
  polarTransitionsVsUsno,
  provenance,
  publishedAyanamsa,
  riseSetVsUsno,
  seasonsVsUsno,
  spicaSiderealLongitude,
  spicaVsPublished,
  TOLERANCE,
  transitionsVsHorizons,
  TROMSO_ASCENDANT,
  tromsoAscendantExample,
  type AngleCheck,
  type PolarBoundaryComparison,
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
const PLACE_NAMES: Record<string, string> = { tromso: 'Tromsø', utqiagvik: 'Utqiagvik', vardo: 'Vardø' };

const day = (iso: string) => iso.slice(0, 10);
const sec = (x: number) => `${x.toFixed(1)} s`;
const arcsec = (x: number, digits = 2) => `${x.toFixed(digits)}″`;
const signed = (x: number, digits = 2) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(digits)}″`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** 13.333… → "13°20′". */
const degMin = (x: number) => {
  const m = Math.round(x * 60);
  return `${Math.floor(m / 60)}°${String(m % 60).padStart(2, '0')}′`;
};

// Ayana at sunrise (audit CALC-13), as in test/panchang.test.ts.
const delhiOn = (date: string) => computePanchang({ date, location: DELHI, timeZone: IST });
/** The first date whose Delhi sunrise is at or after the instant, and how far the instant is from that date's sunrise. */
function firstSunriseDateAfter(instant: number): { date: string; marginSeconds: number } {
  const date = localDateOf(instant, IST);
  const sunrise = Date.parse(delhiOn(date).sun.sunrise!);
  const first = instant <= sunrise ? date : addDays(date, 1);
  return { date: first, marginSeconds: Math.abs(instant - Date.parse(delhiOn(first).sun.sunrise!)) / 1000 };
}
const turnText = (t: { date: string; turnsTo: string; before: string; on: string }) =>
  t.before !== t.turnsTo && t.on === t.turnsTo ? `${cap(t.turnsTo)} from ${t.date}` : `${t.date}: ${t.before} → ${t.on}`;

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
      rows.push(...polarBoundaryRows());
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

  const solstices = loadFixture<UsnoSeasonsFixture>('usno-seasons.json').years.flatMap((y) =>
    y.data.filter((e) => e.phenom === 'Solstice'),
  );
  const tropicalTurns = solstices.map((e) => {
    const [h, m] = e.time.split(':').map(Number);
    const first = firstSunriseDateAfter(Date.UTC(e.year, e.month - 1, e.day, h!, m!));
    const turnsTo = e.month === 12 ? 'uttarayana' : 'dakshinayana';
    return { ...first, turnsTo, before: delhiOn(addDays(first.date, -1)).ayana, on: delhiOn(first.date).ayana };
  });
  const nearestSolstice = Math.min(...tropicalTurns.map((t) => t.marginSeconds));
  rows.push({
    calculation: 'Ayana (tropical) change date',
    reference: `${fixtureRef('usno-seasons.json', 'USNO API v4, seasons', 'https://aa.usno.navy.mil/api/seasons')}; \`test/panchang.test.ts\` (audit CALC-13)`,
    convention: 'Taken at sunrise: Uttarayana from the first sunrise after the December solstice, Dakshinayana from the first sunrise after the June solstice',
    input: `New Delhi, the ${solstices.length} USNO solstices 2025–2027`,
    expected: tropicalTurns.map((t) => `${cap(t.turnsTo)} from ${t.date}`).join('; '),
    actual: tropicalTurns.map(turnText).join('; '),
    tolerance: `exact date; the nearest solstice is ${(nearestSolstice / 3600).toFixed(1)} h from a sunrise, far outside the ${TOLERANCE.seasonSeconds} s season budget`,
    status: IV,
    pass: tropicalTurns.every((t) => t.before !== t.turnsTo && t.on === t.turnsTo) && nearestSolstice > TOLERANCE.seasonSeconds + 60,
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

/** "2026-01-15, 05-17, 05-18": a date list that repeats the year once. */
function dateList(dates: readonly string[]): string {
  return dates.map((d, i) => (i > 0 && d.slice(0, 4) === dates[i - 1]!.slice(0, 4) ? d.slice(5) : d)).join(', ');
}

/** Actual column of a polar day-boundary comparison. */
function polarSummary(c: PolarBoundaryComparison): string {
  const dates = c.cases.length;
  const warningsOk = dates - c.warningMismatches.length;
  return `${summary(c.stats, sec)}; ${c.absentInBoth} absent in both, ${c.mismatches.length} mismatches; warnings as implied on ${warningsOk} of ${dates} dates`;
}

/** Day boundaries on polar transition and polar edge days vs USNO (audit CALC-2; test/reference-polar-transitions.test.ts). */
function polarBoundaryRows(): RegisterRow[] {
  const IV: Status = 'Independently validated';
  const endpoint = ['USNO Astronomical Applications API v4, rstt/oneday', 'https://aa.usno.navy.mil/api/rstt/oneday'] as const;
  const rule =
    'Upper limb, standard refraction, as above. The expected boundaries come from the USNO events alone with the engine’s rule: sunset = first within 24 h after the sunrise, next sunrise = first within 24 h after that sunset, previous sunset = last within 24 h before the sunrise; a daytime or night of 24 h or more has none (24 h is an app convention, not a traditional rule). A missing boundary must be missing in both and named in the Panchang `warnings`';
  const tol = TOLERANCE.riseSetSeconds;

  const t = polarTransitionsVsUsno();
  const tromso = polarTransitionPlace();
  const e = polarEdgesVsUsno();
  const edgePlace = (id: string) => {
    const l = POLAR_EDGE_LOCATIONS.find((x) => x.id === id)!;
    return `${PLACE_NAMES[id]} (${l.latitude.toFixed(2)}° N)`;
  };
  const edgeDates = POLAR_EDGE_LOCATIONS.reduce((n, l) => n + POLAR_EDGE_DATES[l.id]!.length, 0);
  return [
    {
      calculation: 'Day boundaries on polar transition days: sunrise, the sunset after it, the next sunrise and the previous sunset',
      reference: `${fixtureRef('usno-rise-set-polar-transitions.json', ...endpoint)}; \`test/reference-polar-transitions.test.ts\` (audit CALC-2)`,
      convention: rule,
      input: `${PLACE_NAMES[tromso.id]} (${tromso.latitude.toFixed(2)}° N), ${dateList(POLAR_TRANSITION_CASES.map(([d]) => d))}: first sunrise after the polar night, start and end of the midnight sun, last sunrise before the polar night`,
      expected: 'USNO local time (HH:MM); none where USNO implies none',
      actual: polarSummary(t),
      tolerance: `≤ ${tol} s`,
      status: IV,
      pass:
        t.stats.count === POLAR_TRANSITION_BOUNDARIES && t.stats.maxAbs <= tol && t.mismatches.length === 0 && t.warningMismatches.length === 0,
    },
    {
      calculation:
        'Day boundaries on polar edge days: a first sunrise after a date without one, and a night that ends on the same civil date',
      reference: `${fixtureRef('usno-rise-set-polar-edges.json', ...endpoint)}; \`test/reference-polar-transitions.test.ts\` (review of the CALC-2 and CALC-3 fixes)`,
      convention: `${rule}. Also the first sunrise, or none, on every fixture date`,
      input: `${POLAR_EDGE_CASES.map(([id, date]) => `${edgePlace(id)} ${date}`).join('; ')}; first sunrise on ${edgeDates} dates`,
      expected: 'USNO local time (HH:MM); none where USNO implies none',
      actual: `${polarSummary(e)}. First sunrise: ${e.firstSunrise.agree} agree, ${e.firstSunrise.absentInBoth} absent in both, ${e.firstSunrise.mismatches.length} mismatches`,
      tolerance: `≤ ${tol} s`,
      status: IV,
      pass:
        e.stats.count === POLAR_EDGE_BOUNDARIES &&
        e.stats.maxAbs <= tol &&
        e.mismatches.length === 0 &&
        e.warningMismatches.length === 0 &&
        e.firstSunrise.pairs.length === edgeDates &&
        e.firstSunrise.mismatches.length === 0,
    },
  ];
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
      '`src/panchang/periods.ts`: 8th and 11th day muhurta, 8th night muhurta, 14th muhurta of the previous night; no source citation; `test/panchang.test.ts`',
    convention: 'Muhurta = 1/15 of day or night; same every weekday (Abhijit carries a “not observed on Wednesday” note)',
    input: `${synth} (all 7 weekdays)`,
    expected: muhurtaKeys.map((k) => `${k.replace('-muhurta', '')} ${MUHURTAS_12H[k]}`).join(' · '),
    actual: muhurtaActual.join(' · '),
    tolerance: EXACT_TIME,
    status: P,
    pass: muhurtaKeys.every((k, i) => muhurtaActual[i] === `${k.replace('-muhurta', '')} ${MUHURTAS_12H[k]}`),
  });

  // Planner's in-span Brahma Muhurta (audit CALC-3), as in test/muhurat.test.ts.
  const D = BRAHMA_IN_SPAN.delhi;
  const V = BRAHMA_IN_SPAN.vardo;
  const delhi = brahmaInSpanDelhi();
  const delhiAgree = delhi.days.filter((d) => d.credited !== null && d.credited.contiguous && d.nextBrahma !== null && sameJson(d.credited.range, d.nextBrahma)).length;
  const delhiFirst = creditedBrahma(delhi.result, D.startDate)?.range ?? null;
  const vardo = brahmaInSpanVardo();
  const clock = (iso: string | null) => (iso ? iso.slice(11, 19) : '—');
  const isoRange = (r: readonly (string | null)[] | null) => (r ? `${r[0]!.slice(0, 10)} ${clock(r[0]!)}–${clock(r[1]!)}` : '—');
  rows.push({
    calculation: 'Brahma Muhurta inside the Muhurat planner’s search span (sunrise → next sunrise)',
    reference:
      'Engine-pinned; `findMuhurat` in `src/muhurat/planner.ts` (rule `brahma-before-next-sunrise`); `test/muhurat.test.ts` (audit CALC-3). Brahma Muhurta itself as in the row above',
    convention:
      'The Panchang lists the Brahma Muhurta of the night before sunrise, outside the search span. The planner uses the 14th of the 15 muhurtas of the day’s own night (sunset → next sunrise); where the next date starts at that sunrise this is the Brahma Muhurta the next date’s Panchang lists',
    input: `New Delhi, ${D.days} days from ${D.startDate}, Brahma Muhurta preferred; Vardø (${V.location.latitude.toFixed(2)}° N) ${V.date}, whose night ${clock(V.night[0])}–${clock(V.night[1])} ends on the same civil date (no sunrise on ${addDays(V.date, 1)})`,
    expected: `Each Delhi day credits the next date’s Panchang Brahma Muhurta, as one contiguous stretch; ${D.startDate}: ${isoRange(D.first)}. Vardø: ${isoRange(V.credited)}`,
    actual: `${delhiAgree} of ${D.days} days equal the next date’s Panchang value; ${D.startDate}: ${isoRange(delhiFirst)}. Vardø: ${isoRange(vardo.credited?.range ?? null)} (14th of 15 parts of ${vardo.night.map(clock).join('–')}: ${isoRange(vardo.ownNight)})`,
    tolerance: 'exact (to the second)',
    status: P,
    pass:
      delhiAgree === D.days &&
      delhi.days.length === D.days &&
      sameJson(delhiFirst, D.first) &&
      vardo.credited !== null &&
      vardo.credited.contiguous &&
      sameJson(vardo.credited.range, V.credited) &&
      sameJson(vardo.credited.range, vardo.ownNight) &&
      sameJson(vardo.night, V.night),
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
    reference: '`HORA_ORDER` (descending geocentric period, the Chaldean order) in `src/panchang/tables.ts`; rule stated, no source citation; `test/panchang.test.ts`',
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
      '`tithiKey`, `karanaKey` in `src/panchang/tables.ts` (fixed karanas Kimstughna, Shakuni, Chatushpada, Naga); no source citation; `test/panchang.test.ts`',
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
    reference: 'Engine-pinned; `test/panchang.test.ts` (2026-03-19, between these dates, is in the next row)',
    convention: 'Year follows the amanta month at sunrise (Chaitradi)',
    input: 'New Delhi, 2026-03-18 and 2026-03-20',
    expected: '2026-03-18: Phalguna, VS 2082 / Shaka 1947; 2026-03-20: Chaitra, VS 2083 / Shaka 1948',
    actual: `${samvatText(before)}; ${samvatText(after)}`,
    tolerance: 'exact',
    status: P,
    pass: before.samvat.vikram === 2082 && before.samvat.shaka === 1947 && after.samvat.vikram === 2083 && after.samvat.shaka === 1948,
  });

  // Sidereal ayana at sunrise (audit CALC-13), as in test/panchang.test.ts.
  const siderealTurns = (
    [
      [90, 'dakshinayana'],
      [270, 'uttarayana'],
      [90, 'dakshinayana'],
    ] as const
  ).reduce<Array<{ date: string; turnsTo: string; before: string; on: string }>>((acc, [target, turnsTo]) => {
    const after = acc.length ? Date.parse(`${acc[acc.length - 1]!.date}T00:00:00Z`) + 86_400_000 : Date.parse('2025-06-01T00:00:00Z');
    const { date } = firstSunriseDateAfter(nextSunSiderealCrossing(target, after));
    acc.push({ date, turnsTo, before: delhiOn(addDays(date, -1)).ayanaSidereal, on: delhiOn(date).ayanaSidereal });
    return acc;
  }, []);
  rows.push({
    calculation: 'Ayana (sidereal) change date',
    reference:
      'Engine-pinned; `test/panchang.test.ts` (audit CALC-13). Uses the same sidereal Sun as the sankranti and sun-sign rows; no printed almanac compared',
    convention:
      'Taken at sunrise: Uttarayana from the first sunrise after Makara Sankranti (Sun enters sidereal 270°), Dakshinayana from the first sunrise after Karka Sankranti (90°), as most printed Panchangs count it',
    input: 'New Delhi, Karka Sankranti 2025, Makara Sankranti 2026, Karka Sankranti 2026',
    expected: 'Dakshinayana from 2025-07-17; Uttarayana from 2026-01-15; Dakshinayana from 2026-07-17',
    actual: siderealTurns.map(turnText).join('; '),
    tolerance: 'exact date',
    status: P,
    pass:
      siderealTurns.map((t) => `${t.turnsTo}@${t.date}`).join(',') === 'dakshinayana@2025-07-17,uttarayana@2026-01-15,dakshinayana@2026-07-17' &&
      siderealTurns.every((t) => t.before !== t.turnsTo && t.on === t.turnsTo),
  });

  // Samvat and month at sunrise on a kshaya Pratipada (audit CALC-9), as in test/panchang.test.ts.
  const K9 = KSHAYA_PRATIPADA_2026;
  const k9 = kshayaPratipadaFacts(
    computePanchang({ date: K9.date, location: DELHI, timeZone: IST }),
    computePanchang({ date: K9.next.date, location: DELHI, timeZone: IST }),
  );
  const k9Text = (f: typeof K9) =>
    `${f.date}: tithis at sunrise and after ${f.tithiNumbers.join(', ')}; Pratipada from ${f.pratipadaStart.slice(11)}${f.pratipadaKshaya ? ', ends before the next sunrise (kshaya)' : ''}; ${cap(f.amanta.key)}, VS ${f.samvat.vikram} / Shaka ${f.samvat.shaka}. ${f.next.date}: ${cap(f.next.tithi.paksha)} ${cap(f.next.tithi.key)}, ${cap(f.next.amanta.key)}, VS ${f.next.samvat.vikram} / Shaka ${f.next.samvat.shaka}`;
  rows.push({
    calculation: 'Samvat and lunar month taken at sunrise when Chaitra Shukla Pratipada is kshaya',
    reference:
      'Engine-pinned; `test/panchang.test.ts` (audit CALC-9). The Pratipada start agrees with the USNO new moon (01:23 UT, `usno-moon-phases.json`). Published calendars are said to mark 19 Mar 2026 as the New Year; that observance rule is not applied and no citable source for it is stored (PAN-17)',
    convention:
      'Month and year are those in force at sunrise (`method.samvat`, `method.lunarMonth`); the year changes at the first sunrise in amanta Chaitra. A Pratipada that starts after sunrise and ends before the next one never holds a sunrise',
    input: `New Delhi, ${K9.date} and ${K9.next.date}`,
    expected: k9Text(K9),
    actual: k9Text(k9),
    tolerance: 'exact (Pratipada start to the minute)',
    status: P,
    pass: isDeepStrictEqual(k9, K9),
  });

  // Near-boundary flags at sunrise (audit CALC-8), as in test/udaya.test.ts.
  const B = UDAYA_TITHI_BUDGET_SECONDS;
  const flagText = (f: PinnedFlag) => {
    const udaya = f.key === 'udaya-tithi-near-boundary';
    return `${udaya ? 'udaya' : 'kshaya'} flag, ${f.marginSeconds.toFixed(1)} s ${f.side === 'after-sunrise' ? 'after' : 'before'} ${udaya ? 'sunrise' : 'the next sunrise'} (tithi ${f.endingTithi} → ${f.beginningTithi})`;
  };
  const secondsText = (x: number) => `${Math.abs(x).toFixed(1)} s ${x < 0 ? 'before' : 'after'} sunrise`;
  const nbText = (c: { label: string; tithis: number[]; flags: PinnedFlag[] }, nearest: number | undefined) =>
    `${c.label}: tithis ${c.tithis.join(', ')}; ${c.flags.length ? c.flags.map(flagText).join('; ') : 'no flag'}${nearest !== undefined ? `; nearest boundary ${secondsText(nearest)}` : ''}`;
  const nbChecks = NEAR_BOUNDARY_CASES.map((c) => ({ c, r: nearBoundaryCaseCheck(c) }));
  const nbScan = nearBoundaryScan();
  const nbPlaces = NEAR_BOUNDARY_SCAN.places.map((x) => x.name).join(', ');
  rows.push({
    calculation: 'Udaya and kshaya tithi near-boundary flags (`udaya-tithi-near-boundary`, `kshaya-tithi-near-boundary`)',
    reference: `Engine-pinned; \`src/panchang/udaya.ts\`, \`test/udaya.test.ts\` (audit CALC-8). The ${B} s budget is the largest sunrise or sunset error measured against USNO plus the largest tithi-end error measured against DE441 (rows above), rounded up; the test recomputes it from those fixtures. Which day another almanac picks is not compared`,
    convention: `Flagged when a tithi boundary is less than ${B} s from the sunrise (the udaya tithi), or from the next sunrise when the tithi ending there began after this sunrise (kshaya or not). The computed tithi is still reported. Covers the engine’s own error only: another sunrise convention or ephemeris can differ by more`,
    input: `${NEAR_BOUNDARY_CASES.map((c) => c.label).join('; ')}; every date from ${NEAR_BOUNDARY_SCAN.from} to ${addDays(NEAR_BOUNDARY_SCAN.to, -1)} at ${nbPlaces}`,
    expected: `${NEAR_BOUNDARY_CASES.map((c) => nbText(c, c.nearestSeconds)).join('. ')}. Scan: flags exactly where an independent search finds a boundary less than ${B} s away`,
    actual: `${nbChecks.map(({ c, r }) => nbText({ ...r, label: c.label }, c.nearestSeconds !== undefined ? r.nearest : undefined)).join('. ')}. Scan: ${nbScan.checked - nbScan.mismatches.length} of ${nbScan.checked} days as expected; ${nbScan.udaya} udaya and ${nbScan.kshaya} kshaya flags; closest unflagged boundary ${nbScan.closestUnflaggedSeconds.toFixed(1)} s from sunrise`,
    tolerance: 'exact (margins to 0.1 s)',
    status: P,
    pass: nbChecks.every(({ r }) => r.mismatches.length === 0) && nbScan.mismatches.length === 0 && nbScan.udaya > 0 && nbScan.kshaya > 0,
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
    reference: '`VIMSHOTTARI_ORDER` and `VIMSHOTTARI_YEARS` in `src/panchang/tables.ts`; no source citation; `test/kundli.test.ts`',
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

  // Ascendant property checks: a seeded sample from the ranges test/kundli.test.ts draws from
  // (helpers/verification.ts), with the same checks and tolerances.
  const S = ASCENDANT_SAMPLE;
  const rand = mulberry32(20261231);
  const randomInstant = () => Math.floor(S.fromMs + rand() * (S.toMs - S.fromMs));
  const randomLongitude = () => -180 + rand() * 360;
  const horizonTol = TOLERANCE.ascendantHorizon;
  let maxAlt = 0;
  let minAz = 360;
  let maxAz = 0;
  let maxMc = 0;
  let polarRuns = 0;
  for (let i = 0; i < S.runs; i++) {
    const ms = randomInstant();
    const lat = -S.maxLatitude + rand() * 2 * S.maxLatitude;
    const h = ascendantOnHorizon(ms, lat, randomLongitude());
    if (Math.abs(lat) > S.polarCircle) polarRuns++;
    maxAlt = Math.max(maxAlt, Math.abs(h.altitude));
    minAz = Math.min(minAz, h.azimuth);
    maxAz = Math.max(maxAz, h.azimuth);
    maxMc = Math.max(maxMc, h.mcSinAzimuth);
  }
  rows.push({
    calculation: 'Ascendant and midheaven',
    reference: 'Property check only (no independent reference): astronomy-engine’s own horizon transform; `test/kundli.test.ts`',
    convention: 'Ascendant = rising point of the ecliptic on the eastern horizon; MC on the meridian',
    input: `${S.runs.toLocaleString('en')} seeded random instants 1900–2100, latitude uniform in ±${S.maxLatitude}°, longitude uniform (the test draws a new sample from the same ranges on every run)`,
    expected: `Ascendant altitude 0 and azimuth 0°–180°; MC azimuth 0° or 180°; more than ${S.minPolarRuns} instants inside a polar circle`,
    actual: `max |altitude| ${maxAlt.toExponential(1)}°; azimuth ${minAz.toFixed(1)}°–${maxAz.toFixed(1)}°; max |sin MC azimuth| ${maxMc.toExponential(1)}; ${polarRuns} inside a polar circle (|latitude| > ${S.polarCircle}°)`,
    tolerance: `< ${horizonTol}`,
    status: P,
    pass: maxAlt < horizonTol && minAz > 0 && maxAz < 180 && maxMc < horizonTol && polarRuns > S.minPolarRuns,
  });

  // Polar-circle rule (audit CALC-4).
  const [polarLo, polarHi] = S.polarLatitude;
  let swaps = 0;
  let maxDeviation = 0;
  let polarMaxAlt = 0;
  let polarMinAz = 360;
  let polarMaxAz = 0;
  for (let i = 0; i < S.polarRuns; i++) {
    const ms = randomInstant();
    const lat = (rand() < 0.5 ? -1 : 1) * (polarLo + rand() * (polarHi - polarLo));
    const c = polarAscendantCheck(ms, lat, randomLongitude());
    if (c.swapped) swaps++;
    maxDeviation = Math.max(maxDeviation, c.deviationDeg);
    polarMaxAlt = Math.max(polarMaxAlt, Math.abs(c.altitude));
    polarMinAz = Math.min(polarMinAz, c.azimuth);
    polarMaxAz = Math.max(polarMaxAz, c.azimuth);
  }
  const T = TROMSO_ASCENDANT;
  const tx = tromsoAscendantExample();
  // Same closeness as the test's toBeCloseTo(…, 2) for longitudes and (…, 1) for azimuths.
  const close = (a: number, b: number, digits: number) => Math.abs(a - b) < 10 ** -digits / 2;
  const tromsoText = (x: { textbookDeg: number; textbookAzimuth: number; ascendantDeg: number; azimuth: number }) =>
    `textbook ${x.textbookDeg.toFixed(2)}° at azimuth ${x.textbookAzimuth.toFixed(2)}° → ${x.ascendantDeg.toFixed(2)}° at azimuth ${x.azimuth.toFixed(2)}°`;
  rows.push({
    calculation: 'Ascendant inside the polar circles: the rising point, never the setting one',
    reference:
      'Property check only (no independent reference): astronomy-engine’s own horizon transform. Convention of the Swiss Ephemeris documentation §6.4 (https://www.astro.com/swisseph/swisseph.htm, retrieved 2026-12-31): “We make sure that the ascendant is always in the eastern hemisphere”; `test/kundli.test.ts` (audit CALC-4)',
    convention:
      'Textbook formula ASC = atan2(cos RAMC, −(sin RAMC cos ε + tan φ sin ε)). Where its point lies west of the meridian (possible only for |φ| > 90° − ε) the engine adds 180°. The MC formula is unchanged and the MC can be below the horizon, as in the Swiss Ephemeris; older software (Placalc) differs',
    input: `${S.polarRuns} seeded random instants 1900–2100, latitude uniform in ${polarLo}°–${polarHi}° N or S, longitude uniform (the test draws a new sample each run); audit example Tromsø ${T.latitude}° N ${T.longitude}° E, ${T.utc}`,
    expected: `Engine = textbook value, + 180° where that value’s azimuth is over 180°; on the horizon with azimuth 0°–180°; the swap used more than ${S.minSwaps} times. Tromsø: ${tromsoText(T)}`,
    actual: `swap used at ${swaps} of ${S.polarRuns}; max |engine − expected| ${maxDeviation.toExponential(1)}°; max |altitude| ${polarMaxAlt.toExponential(1)}°; azimuth ${polarMinAz.toFixed(1)}°–${polarMaxAz.toFixed(1)}°. Tromsø: ${tromsoText(tx)}`,
    tolerance: `< ${TOLERANCE.ascendantSwapDeg}° (swap); < ${horizonTol}° (altitude); Tromsø to 0.005° (azimuth 0.05°)`,
    status: P,
    pass:
      maxDeviation < TOLERANCE.ascendantSwapDeg &&
      polarMaxAlt < horizonTol &&
      polarMinAz > 0 &&
      polarMaxAz < 180 &&
      swaps > S.minSwaps &&
      close(tx.textbookDeg, T.textbookDeg, 2) &&
      close(tx.textbookAzimuth, T.textbookAzimuth, 1) &&
      close(tx.ascendantDeg, T.ascendantDeg, 2) &&
      close(tx.azimuth, T.azimuth, 1) &&
      Math.abs(tx.altitude) < horizonTol,
  });

  // Kundli warnings (audit CALC-12, CALC-5), as in test/kundli.test.ts.
  const N = NAVAMSA_SENSITIVITY;
  const flagged = navamsaCaseCheck('flagged');
  const steady = navamsaCaseCheck('steady');
  const scan = navamsaWarningScan();
  const warningsText = (w: readonly string[]) => (w.length ? w.join(', ') : 'none');
  const neighbourText = (n: Record<string, string | null>) => {
    const entries = Object.entries(n);
    const same = entries.every(([, v]) => v === entries[0]![1]);
    return same && entries.length > 1 ? `${cap(entries[0]![1] ?? '—')} at ${entries[0]![0]}–${entries.at(-1)![0]}` : entries.map(([t, v]) => `${cap(v ?? '—')} at ${t}`).join(', ');
  };
  const scanFrom = `${String(Math.floor(N.scan.fromMinute / 60)).padStart(2, '0')}:${String(N.scan.fromMinute % 60).padStart(2, '0')}`;
  rows.push({
    calculation: 'Navamsa (D9) ascendant sensitivity warning (`navamsa-ascendant-sensitive`)',
    reference: 'Engine-pinned; `src/kundli/kundli.ts`; `test/kundli.test.ts` (audit CALC-12)',
    convention:
      'Raised when the D9 lagna at any whole minute 1 to 5 minutes from the birth time differs from the one at birth. Minute sampling is exact up to 66° latitude, where the ascendant moves at most about 11° a minute. An approximate time is disclosed by `birth-time-approximate`, whose text names the D9 lagna',
    input: `New Delhi 2000-01-01 ${N.flagged.time} and ${N.steady.time} IST; every minute from 2000-01-01 ${scanFrom} for ${N.scan.minutes} minutes`,
    expected: `${N.flagged.time}: ${cap(N.flagged.rashi)} ${N.flagged.degreeRange.map(degMin).join('–')}, D9 ${cap(N.flagged.d9)}, ${neighbourText(N.flagged.neighbours)}; warnings: ${warningsText(N.flagged.warnings)}. ${N.steady.time}: ${cap(N.steady.rashi)} ${N.steady.degreeRange.map(degMin).join('–')}, D9 ${cap(N.steady.d9)}, ${neighbourText(N.steady.neighbours)}; warnings: ${warningsText(N.steady.warnings)}. Scan: warning exactly when a D9 lagna 1–5 min away differs`,
    actual: `${N.flagged.time}: ${cap(flagged.rashi)} ${flagged.dms}, D9 ${cap(flagged.d9 ?? '—')}, ${neighbourText(flagged.neighbours)}; warnings: ${warningsText(flagged.warnings)}. ${N.steady.time}: ${cap(steady.rashi)} ${steady.dms}, D9 ${cap(steady.d9 ?? '—')}, ${neighbourText(steady.neighbours)}; warnings: ${warningsText(steady.warnings)}. Scan: ${scan.checked - scan.mismatches.length} of ${scan.checked} minutes as expected, ${scan.flagged} flagged`,
    tolerance: 'exact',
    status: P,
    pass: flagged.mismatches.length === 0 && steady.mismatches.length === 0 && scan.checked === N.scan.minutes && scan.mismatches.length === 0,
  });

  const H = HISTORICAL_LOCAL_TIME_CASES;
  const hCases = [...H.southAsia, ...H.localMeanTime];
  const hMismatches = historicalLocalTimeMismatches(hCases);
  // "Asia/Kolkata 1955-12-31 23:59", "Asia/Dhaka 1955-12-31 23:59" … → "Asia/Kolkata, Dhaka … 1955-12-31 23:59".
  const caseList = (flag: boolean) => {
    const groups = new Map<string, string[]>();
    for (const c of hCases.filter((x) => x.flagged === flag)) {
      const zone = /^Asia\/(\S+) (.+)$/.exec(c.label);
      const key = zone ? zone[2]! : c.label;
      groups.set(key, [...(groups.get(key) ?? []), ...(zone ? [zone[1]!] : [])]);
    }
    return [...groups].map(([rest, zones]) => (zones.length ? `Asia/${zones.join(', ')} ${rest}` : rest)).join('; ');
  };
  rows.push({
    calculation: 'Historical local time warning (`historical-local-time`)',
    reference:
      'Engine-pinned; `HISTORICAL_LOCAL_TIME` in `src/kundli/kundli.ts`, source note: the tz database’s India notes (`asia` file, release 2026f), which say city times survived for “nearly half a century” after 1906. A disclosure threshold, not a per-city history; `test/kundli.test.ts` (audit CALC-5)',
    convention:
      'Raised when the birth time is known and either the zone is one of the 7 listed South Asian zones (or a tz alias) and the date is before 1956-01-01, or the tz database gives local mean time for the instant. The offset used is still the tz database’s: no clock override exists (KUN-03)',
    input: `${hCases.length} births (${H.southAsia.length} South Asian, ${H.localMeanTime.length} local mean time)`,
    expected: `Flagged: ${caseList(true)}. Not flagged: ${caseList(false)}`,
    actual: `${hCases.length - hMismatches.length} of ${hCases.length} as expected${hMismatches.length ? `; ${hMismatches.join('; ')}` : ''}`,
    tolerance: 'exact',
    status: P,
    pass: hMismatches.length === 0 && hCases.length === 23,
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
      'Positions before 1900 or after 2050',
      'None. JPL fixtures span 1900–2050 (audit CALC-10)',
      'Same ephemeris (astronomy-engine VSOP87 / NAO ILE) and ΔT extrapolation',
      'Birth dates 1800–1899 and planner dates after 2050',
    ),
    row(
      'Birth positions when the clock in use was not the tz database’s (local mean time, Bombay Time, Calcutta Time)',
      'None. Audit CALC-5: the tz database offset is still used. The `historical-local-time` warning (pinned above) says so; a clock override is not implemented (KUN-03)',
      'IANA time zone database offsets',
      'Births in South Asia before 1956, and anywhere the tz database gives local mean time',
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
    'usno-rise-set-polar-transitions.json',
    'usno-rise-set-polar-edges.json',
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
    '  documentation, Spica under Lahiri), the expected values of traditional tables, property checks',
    '  (the ascendant rows) and engine-pinned warnings. A pinned row shows the encoding is stable and',
    '  matches the stated value or rule, not that the rule is the right one.',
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
