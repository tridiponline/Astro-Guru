/**
 * Comparisons of engine output with the stored reference fixtures, and the
 * ascendant property checks. The accuracy tests assert on these results, and
 * scripts/verification-register.ts prints the same numbers into
 * docs/CALCULATION_VERIFICATION.md, so the register and the tests cannot
 * disagree about what was measured or what tolerance applies.
 */
import * as A from 'astronomy-engine';
import { localSiderealDeg, tropicalAscendant, tropicalMidheaven } from '../../src/ascendant';
import { meanAyanamsa, trueAyanamsa } from '../../src/ayanamsa';
import {
  meanNodeLongitude,
  nutationAndObliquity,
  osculatingNodeJ2000,
  tropicalPosition,
  ttDaysSinceJ2000,
  type Body,
} from '../../src/ephemeris';
import { nextMoonPhase, nextSunTropicalCrossing, type MoonPhaseTarget } from '../../src/lunar';
import { angleDiff, atan2Deg, cosDeg, DEG, MS_PER_DAY, norm360, sinDeg, tanDeg } from '../../src/math';
import { hinduDayBounds, POLAR_SPAN_MS, type HinduDayBounds, type PanchangWarning } from '../../src/panchang/dayBoundaries';
import { computePanchang } from '../../src/panchang/panchang';
import { riseSetOnLocalDay } from '../../src/riseSet';
import { localDateOf, toLocalIso } from '../../src/time';
import {
  POLAR_EDGE_DATES,
  POLAR_EDGE_LOCATIONS,
  POLAR_TRANSITION_LOCATION_ID,
  REFERENCE_LOCATIONS,
  type ReferenceLocation,
} from '../fixtures/reference-plan';
import {
  interpolateAngle,
  jdToMs,
  loadFixture,
  stats,
  usnoLocalToMs,
  type ErrorStats,
  type HorizonsHourlyFixture,
  type HorizonsInstantsFixture,
  type UsnoPhen,
  type UsnoPhasesFixture,
  type UsnoRiseSetFixture,
  type UsnoSeasonsFixture,
} from './reference';

/** Test tolerances. Changing one needs a reason recorded in docs/ACCURACY.md. */
export const TOLERANCE = {
  /** USNO rounds to the minute (±30 s); engine error budget 15 s. */
  riseSetSeconds: 45,
  moonPhaseSeconds: 45,
  /** Engine solar error ≤ 2″ (≈ 49 s of time) plus USNO rounding (30 s). */
  seasonSeconds: 90,
  /** Max |error| in arcseconds vs DE441, per body. */
  longitudeArcsec: {
    sun: 3,
    moon: 15,
    mercury: 10,
    venus: 15,
    mars: 10,
    jupiter: 10,
    saturn: 15,
    uranus: 15,
    neptune: 25,
    pluto: 10,
  } satisfies Record<Body, number>,
  /**
   * Measured worst case 9.9 s (karana). 15 s leaves margin over that and
   * still catches a regression the old 20 s let through (audit TEST-13).
   */
  transitionSeconds: 15,
  osculatingNodeArcsec: 15,
  /** Meeus gives Ω to four decimals. */
  meanNodeDeg: 0.0001,
  /** The IAE anchor is reproduced to the nutation difference (+16.77″ in the Swiss Ephemeris mean anchor vs +16.81″ from IAU 2000B: 0.04″). */
  lahiriAnchorArcsec: 0.1,
  /**
   * IAE uses IAU 1976 precession, whose rate is 0.30″/century above IAU 2006
   * (≤ 0.19″ by 2020 from the 1956 anchor), plus an unexplained 0.06″ in the
   * IAE 2019 values (Swiss Ephemeris documentation, Appendix E) and 0.01″
   * printing precision.
   */
  iaeMeanAyanamsaArcsec: 0.3,
  /** Published to the arcsecond (±0.5″) plus star-catalogue and precession-model differences. */
  spicaArcsec: 1,
  /** Ascendant altitude (degrees) and |sin azimuth| of the midheaven in the horizon property checks. */
  ascendantHorizon: 1e-4,
  /** Engine ascendant vs the textbook value (+ 180° where that is the setting point), degrees. */
  ascendantSwapDeg: 1e-9,
} as const;

export type Limb = 'tithi' | 'karana' | 'nakshatra' | 'yoga';
export const LIMBS: readonly Limb[] = ['tithi', 'karana', 'nakshatra', 'yoga'];

export interface Provenance {
  file: string;
  source: string;
  retrievedAt: string;
}

/** Source line and retrieval time recorded in a fixture file. */
export function provenance(file: string): Provenance {
  const f = loadFixture<{ source: string; retrievedAt: string }>(file);
  return { file, source: f.source, retrievedAt: f.retrievedAt };
}

// ---------------------------------------------------------------------------
// USNO: rise/set, moon phases, seasons

export interface RiseSetComparison {
  stats: ErrorStats;
  /** Events one side reports and the other does not (polar day/night). */
  presenceMismatches: string[];
  /** Events neither side reports (both agree there is no rise or no set). */
  absentInBoth: number;
}

function firstPhen(phens: UsnoPhen[], name: 'Rise' | 'Set'): string | null {
  return phens.find((p) => p.phen === name)?.time ?? null;
}

export function riseSetVsUsno(body: 'sun' | 'moon'): RiseSetComparison {
  const fixture = loadFixture<UsnoRiseSetFixture>('usno-rise-set.json');
  const locById = new Map(REFERENCE_LOCATIONS.map((l) => [l.id, l]));
  const errors: Array<{ value: number; label: string }> = [];
  const presenceMismatches: string[] = [];
  let absentInBoth = 0;
  for (const rec of fixture.records) {
    const loc = locById.get(rec.location)!;
    const engine = riseSetOnLocalDay(body, rec.date, loc.timeZone, loc);
    const phens = body === 'sun' ? rec.sun : rec.moon;
    for (const kind of ['Rise', 'Set'] as const) {
      const usno = firstPhen(phens, kind);
      const mine = kind === 'Rise' ? engine.rise : engine.set;
      const label = `${body} ${kind} ${rec.location} ${rec.date}`;
      if (usno === null || mine === null) {
        if ((usno === null) !== (mine === null)) presenceMismatches.push(`${label}: usno=${usno} engine=${mine}`);
        else absentInBoth++;
        continue;
      }
      const ref = usnoLocalToMs(rec.date, usno, rec.tzOffsetHours);
      errors.push({ value: (mine - ref) / 1000, label });
    }
  }
  return { stats: stats(errors), presenceMismatches, absentInBoth };
}

// ---------------------------------------------------------------------------
// USNO: day boundaries on polar transition and polar edge days (audit CALC-2)

/** One day boundary from the engine beside the one the USNO events imply; null means none within 24 h. */
export interface BoundaryPair {
  label: string;
  timeZone: string;
  engine: number | null;
  usno: number | null;
}

type SunEventKind = 'Rise' | 'Set';

/**
 * The Sun's rises and sets that USNO lists for one place, with lookups that
 * apply the engine's documented rule to the USNO events alone: the sunset is
 * the first one within 24 h after the sunrise, the next sunrise the first
 * within 24 h after that sunset, the previous sunset the last within 24 h
 * before the sunrise; a daytime or night of 24 h or more is polar and has no
 * such boundary. An expected "none" is only accepted when the fixture covers
 * the whole 24 h it was looked for in: the lookups throw otherwise.
 */
export function usnoSunEvents(records: UsnoRiseSetFixture['records'], place: ReferenceLocation) {
  const events = records.flatMap((rec) =>
    rec.sun
      .filter((p): p is { phen: SunEventKind; time: string } => (p.phen === 'Rise' || p.phen === 'Set') && p.time !== null)
      .map((p) => ({ kind: p.phen, ms: usnoLocalToMs(rec.date, p.time, rec.tzOffsetHours) })),
  );
  const covered = new Set(records.map((r) => r.date));

  function requireDate(date: string) {
    if (!covered.has(date)) throw new Error(`No USNO data for ${place.id} ${date} in the fixture`);
  }

  /** Throws unless the fixture has a record for every civil date that [from, to] touches. */
  function requireCovered(from: number, to: number) {
    for (let t = from; ; t += MS_PER_DAY / 2) {
      requireDate(localDateOf(Math.min(t, to), place.timeZone));
      if (t >= to) break;
    }
  }

  function firstAfter(kind: SunEventKind, after: number): number | null {
    const found = events.find((e) => e.kind === kind && e.ms > after && e.ms < after + POLAR_SPAN_MS);
    requireCovered(after, found ? found.ms : after + POLAR_SPAN_MS);
    return found ? found.ms : null;
  }

  function lastBefore(kind: SunEventKind, before: number): number | null {
    const found = events.filter((e) => e.kind === kind && e.ms < before && e.ms >= before - POLAR_SPAN_MS).at(-1);
    requireCovered(found ? found.ms : before - POLAR_SPAN_MS, before);
    return found ? found.ms : null;
  }

  /** The first sunrise USNO lists on a civil date, or null (the fixture must cover the date). */
  function riseOn(date: string): number | null {
    requireDate(date);
    return events.find((e) => e.kind === 'Rise' && localDateOf(e.ms, place.timeZone) === date)?.ms ?? null;
  }

  /** Engine boundaries for a date with a sunrise, next to those derived from the USNO events. */
  function compare(date: string): { pairs: BoundaryPair[]; engine: HinduDayBounds } {
    const engine = hinduDayBounds(date, place.timeZone, place);
    const rise = riseOn(date);
    if (rise === null) throw new Error(`USNO lists no sunrise for ${place.id} ${date}`);
    const set = firstAfter('Set', rise);
    const next = set !== null ? firstAfter('Rise', set) : null;
    const previous = lastBefore('Set', rise);
    const pair = (what: string, mine: number | null, usno: number | null): BoundaryPair => ({
      label: `${place.id} ${date} ${what}`,
      timeZone: place.timeZone,
      engine: mine,
      usno,
    });
    return {
      engine,
      pairs: [
        pair('sunrise', engine.sunrise, rise),
        pair('sunset after sunrise', engine.sunset, set),
        pair('next sunrise', engine.nextSunrise, next),
        pair('previous sunset', engine.previousSunset, previous),
      ],
    };
  }

  return { covered, riseOn, compare };
}

/**
 * Boundaries that one side has and the other does not, or that differ by
 * more than the rise/set tolerance. Empty when every pair agrees.
 */
export function boundaryMismatches(pairs: BoundaryPair[]): string[] {
  const show = (ms: number | null, zone: string) => (ms === null ? 'none' : toLocalIso(ms, zone));
  return pairs.filter((p) => !pairAgrees(p)).map((p) => `${p.label}: engine ${show(p.engine, p.timeZone)} vs USNO ${show(p.usno, p.timeZone)}`);
}

/** Both sides have the boundary within the rise/set tolerance, or neither has it. */
function pairAgrees({ engine, usno }: BoundaryPair): boolean {
  if (engine === null || usno === null) return engine === usno;
  return Math.abs(engine - usno) <= TOLERANCE.riseSetSeconds * 1000;
}

/** Error statistics (seconds) over the boundaries that exist on both sides. */
export function boundaryStats(pairs: BoundaryPair[]): ErrorStats {
  return stats(
    pairs
      .filter((p) => p.engine !== null && p.usno !== null)
      .map((p) => ({ value: (p.engine! - p.usno!) / 1000, label: p.label })),
  );
}

/** Tromsø transition dates checked in full, with the warnings their missing boundaries imply. */
export const POLAR_TRANSITION_CASES: Array<[date: string, warnings: PanchangWarning[]]> = [
  ['2026-01-15', ['no-previous-sunset']], // first sunrise after the polar night
  ['2026-05-17', []], // the previous sunset is 76 min before sunrise (a backward search once returned the sunrise itself)
  ['2026-05-18', ['no-sunset-after-sunrise']], // the midnight sun begins
  ['2026-07-26', []], // first sunset after the midnight sun, 30 min before sunrise
  ['2026-07-27', []],
  ['2026-11-27', ['no-next-sunrise']], // last sunrise before the polar night
];
/** Boundaries that exist in POLAR_TRANSITION_CASES: 6 sunrises + 5 sunsets + 4 next sunrises + 5 previous sunsets. */
export const POLAR_TRANSITION_BOUNDARIES = 20;

/** Polar edge dates checked in full (place id, date, implied warnings). */
export const POLAR_EDGE_CASES: Array<[id: string, date: string, warnings: PanchangWarning[]]> = [
  ['utqiagvik', '2026-01-22', ['no-previous-sunset']], // first sunrise after the polar night
  ['vardo', '2026-05-14', []], // sunset 23:47 and next sunrise 23:56 on the same date
];
/** Utqiagvik: sunrise, sunset, next sunrise (no previous sunset); Vardø: all four. */
export const POLAR_EDGE_BOUNDARIES = 7;

export interface PolarBoundaryComparison {
  cases: Array<{ label: string; pairs: BoundaryPair[]; engine: HinduDayBounds; expectedWarnings: PanchangWarning[] }>;
  /** Over the boundaries that exist on both sides, seconds. */
  stats: ErrorStats;
  /** Boundaries both sides say are missing. */
  absentInBoth: number;
  /** Presence or tolerance failures (boundaryMismatches). */
  mismatches: string[];
  /** Dates whose engine warnings differ from the ones the missing boundaries imply. */
  warningMismatches: string[];
}

function summarise(cases: PolarBoundaryComparison['cases']): PolarBoundaryComparison {
  const pairs = cases.flatMap((c) => c.pairs);
  return {
    cases,
    stats: boundaryStats(pairs),
    absentInBoth: pairs.filter((p) => p.engine === null && p.usno === null).length,
    mismatches: boundaryMismatches(pairs),
    warningMismatches: cases
      .filter((c) => JSON.stringify(c.engine.warnings) !== JSON.stringify(c.expectedWarnings))
      .map((c) => `${c.label}: engine ${JSON.stringify(c.engine.warnings)}, expected ${JSON.stringify(c.expectedWarnings)}`),
  };
}

export function polarTransitionPlace(): ReferenceLocation {
  return REFERENCE_LOCATIONS.find((l) => l.id === POLAR_TRANSITION_LOCATION_ID)!;
}

/** Tromsø's 2026 polar transition days vs usno-rise-set-polar-transitions.json. */
export function polarTransitionsVsUsno(): PolarBoundaryComparison {
  const place = polarTransitionPlace();
  const usno = usnoSunEvents(loadFixture<UsnoRiseSetFixture>('usno-rise-set-polar-transitions.json').records, place);
  return summarise(
    POLAR_TRANSITION_CASES.map(([date, expectedWarnings]) => ({ label: `${place.id} ${date}`, ...usno.compare(date), expectedWarnings })),
  );
}

/** USNO events for one polar edge place (usno-rise-set-polar-edges.json). */
export function polarEdgeUsno(id: string) {
  const place = POLAR_EDGE_LOCATIONS.find((l) => l.id === id)!;
  const records = loadFixture<UsnoRiseSetFixture>('usno-rise-set-polar-edges.json').records.filter((r) => r.location === id);
  return { place, ...usnoSunEvents(records, place) };
}

/**
 * Utqiagvik and Vardø vs usno-rise-set-polar-edges.json: the full day
 * boundaries on POLAR_EDGE_CASES, and the first sunrise (or none) on every
 * fixture date.
 */
export function polarEdgesVsUsno(): PolarBoundaryComparison & {
  firstSunrise: { pairs: BoundaryPair[]; agree: number; absentInBoth: number; mismatches: string[] };
} {
  const full = summarise(
    POLAR_EDGE_CASES.map(([id, date, expectedWarnings]) => ({ label: `${id} ${date}`, ...polarEdgeUsno(id).compare(date), expectedWarnings })),
  );
  const firstPairs = POLAR_EDGE_LOCATIONS.flatMap((l) => {
    const usno = polarEdgeUsno(l.id);
    return POLAR_EDGE_DATES[l.id]!.map((date) => ({
      label: `${l.id} ${date} first sunrise`,
      timeZone: l.timeZone,
      engine: hinduDayBounds(date, l.timeZone, l).sunrise,
      usno: usno.riseOn(date),
    }));
  });
  return {
    ...full,
    firstSunrise: {
      pairs: firstPairs,
      agree: firstPairs.filter((p) => p.engine !== null && pairAgrees(p)).length,
      absentInBoth: firstPairs.filter((p) => p.engine === null && p.usno === null).length,
      mismatches: boundaryMismatches(firstPairs),
    },
  };
}

const PHASE_TARGET: Record<string, MoonPhaseTarget> = {
  'New Moon': 0,
  'First Quarter': 90,
  'Full Moon': 180,
  'Last Quarter': 270,
};

function utc(y: number, m: number, d: number, hhmm: string): number {
  const [h, min] = hhmm.split(':').map(Number);
  return Date.UTC(y, m - 1, d, h!, min!);
}

/** Moon phases (elongation 0/90/180/270°) vs USNO, seconds. */
export function moonPhasesVsUsno(): ErrorStats {
  const fixture = loadFixture<UsnoPhasesFixture>('usno-moon-phases.json');
  return stats(
    fixture.years.flatMap((y) =>
      y.phasedata.map((p) => {
        const ref = utc(p.year, p.month, p.day, p.time);
        const t = nextMoonPhase(PHASE_TARGET[p.phase]!, ref - 86_400_000);
        return { value: (t - ref) / 1000, label: `${p.phase} ${p.year}-${p.month}-${p.day}` };
      }),
    ),
  );
}

/** Equinoxes and solstices (tropical solar longitude 0/90/180/270°) vs USNO, seconds. */
export function seasonsVsUsno(): ErrorStats {
  const fixture = loadFixture<UsnoSeasonsFixture>('usno-seasons.json');
  return stats(
    fixture.years.flatMap((y) =>
      y.data
        .filter((e) => e.phenom === 'Equinox' || e.phenom === 'Solstice')
        .map((e) => {
          const ref = utc(e.year, e.month, e.day, e.time);
          const target = e.month === 3 ? 0 : e.month === 6 ? 90 : e.month === 9 ? 180 : 270;
          const t = nextSunTropicalCrossing(target, ref - 5 * 86_400_000);
          return { value: (t - ref) / 1000, label: `${e.phenom} ${e.year}-${e.month}` };
        }),
    ),
  );
}

// ---------------------------------------------------------------------------
// JPL Horizons (DE441)

/** Apparent tropical longitude vs DE441 per body, arcseconds. */
export function longitudesVsHorizons(): Array<{ body: Body; stats: ErrorStats }> {
  const fixture = loadFixture<HorizonsInstantsFixture>('horizons-longitudes.json');
  return fixture.bodies.map((entry) => {
    const body = entry.body as Body;
    const errors = entry.rows.map(([jd, lon]) => {
      const ms = jdToMs(jd);
      const engine = tropicalPosition(body, ms).longitude;
      return { value: angleDiff(engine, lon) * 3600, label: new Date(ms).toISOString() };
    });
    return { body, stats: stats(errors) };
  });
}

/** Osculating lunar node on the J2000 ecliptic vs DE441 elements, arcseconds. */
export function osculatingNodeVsHorizons(): ErrorStats {
  const f = loadFixture<{ rows: Array<{ utc: string; nodeLongitudeDeg: number }> }>('horizons-moon-node.json');
  return stats(f.rows.map((r) => ({ value: angleDiff(osculatingNodeJ2000(Date.parse(r.utc)), r.nodeLongitudeDeg) * 3600, label: r.utc })));
}

const DELHI = { latitude: 28.6139, longitude: 77.209 };

function datesIn(startMs: number, endMs: number): string[] {
  const out: string[] = [];
  for (let t = startMs + 86_400_000; t < endMs - 2 * 86_400_000; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

/**
 * Panchang limb boundaries (Delhi) vs DE441: at every transition instant the
 * engine reports, JPL Sun/Moon longitudes (interpolated from hourly samples)
 * must put the angle on the boundary. The angle error is converted to a time
 * error with the JPL rate. Nakshatra and yoga apply the engine's Lahiri
 * ayanamsa to the JPL longitudes, so they check lunar/solar motion and the
 * root finding, not the ayanamsa.
 */
export function transitionsVsHorizons(): Record<Limb, ErrorStats> {
  const fixture = loadFixture<HorizonsHourlyFixture>('horizons-hourly.json');
  const windows = [...new Set(fixture.windows.map((w) => w.window))];
  const errors: Record<Limb, Array<{ value: number; label: string }>> = { tithi: [], karana: [], nakshatra: [], yoga: [] };
  const division: Record<Limb, number> = { tithi: 12, karana: 6, nakshatra: 360 / 27, yoga: 360 / 27 };

  for (const id of windows) {
    const sun = fixture.windows.find((w) => w.window === id && w.body === 'sun')!.rows;
    const moon = fixture.windows.find((w) => w.window === id && w.body === 'moon')!.rows;
    const first = jdToMs(sun[0]![0]);
    const last = jdToMs(sun[sun.length - 1]![0]);
    const jplSun = (ms: number) => interpolateAngle(sun, ms);
    const jplMoon = (ms: number) => interpolateAngle(moon, ms);
    const angle: Record<Limb, (ms: number) => number> = {
      tithi: (ms) => norm360(jplMoon(ms) - jplSun(ms)),
      karana: (ms) => norm360(jplMoon(ms) - jplSun(ms)),
      nakshatra: (ms) => norm360(jplMoon(ms) - trueAyanamsa(ms)),
      yoga: (ms) => norm360(jplMoon(ms) + jplSun(ms) - 2 * trueAyanamsa(ms)),
    };

    for (const date of datesIn(first, last)) {
      const p = computePanchang({ date, location: DELHI, timeZone: 'Asia/Kolkata' });
      const lists = { tithi: p.tithi, karana: p.karana, nakshatra: p.nakshatra, yoga: p.yoga };
      for (const limb of LIMBS) {
        for (const span of lists[limb]) {
          const t = Date.parse(span.end);
          if (t < first + 7_200_000 || t > last - 7_200_000) continue;
          const boundary = norm360(span.number * division[limb]);
          const fn = angle[limb];
          const rate = angleDiff(fn(t + 1_800_000), fn(t - 1_800_000)) / 3_600_000; // deg per ms
          const errSeconds = -angleDiff(fn(t), boundary) / rate / 1000;
          errors[limb].push({ value: errSeconds, label: `${limb} ${span.key} end ${span.end}` });
        }
      }
    }
  }
  return { tithi: stats(errors.tithi), karana: stats(errors.karana), nakshatra: stats(errors.nakshatra), yoga: stats(errors.yoga) };
}

// ---------------------------------------------------------------------------
// Ayanamsa

/** UTC epoch ms of the instant whose Terrestrial Time Julian date is `jdTT` (engine ΔT). */
export function instantOfJdTT(jdTT: number): number {
  let ms = jdToMs(jdTT);
  for (let i = 0; i < 4; i++) ms -= (ttDaysSinceJ2000(ms) + 2451545 - jdTT) * 86_400_000;
  return ms;
}

export type Dms = [number, number, number];
export function dmsToDeg([d, m, s]: Dms): number {
  const sign = d < 0 ? -1 : 1;
  return sign * (Math.abs(d) + m / 60 + s / 3600);
}

interface PublishedAyanamsaFixture {
  source: string;
  url: string;
  retrievedAt: string;
  lahiriDefinition: { citedAs: string; jdTT: number; dms: Dms; kind: 'true' };
  meanAyanamsa: Array<{ citedAs: string; jdTT: number; dms: Dms }>;
  excludedMeanAyanamsa: Array<{ citedAs: string; jdTT: number; dms: Dms; reason: string }>;
  spica: Array<{ citedAs: string; jdTT: number; annualAberration: boolean; dms: Dms; reading: string }>;
  spicaCatalogue: {
    star: string;
    citedAs: string;
    transcribedFrom: string;
    retrievedAt: string;
    raHms: Dms;
    decDms: Dms;
    pmRaCosDecMasPerYear: number;
    pmDecMasPerYear: number;
    parallaxMas: number;
  };
}

export function publishedAyanamsa(): PublishedAyanamsaFixture {
  return loadFixture<PublishedAyanamsaFixture>('published-ayanamsa.json');
}

export interface AngleCheck {
  citedAs: string;
  jdTT: number;
  expectedDeg: number;
  actualDeg: number;
  /** actual − expected, arcseconds. */
  deltaArcsec: number;
}

/** Engine true ayanamsa at the IAE anchor epoch vs the definition 23°15′00.658″. */
export function lahiriAnchorCheck(): AngleCheck {
  const def = publishedAyanamsa().lahiriDefinition;
  const expectedDeg = dmsToDeg(def.dms);
  const actualDeg = trueAyanamsa(instantOfJdTT(def.jdTT));
  return { citedAs: def.citedAs, jdTT: def.jdTT, expectedDeg, actualDeg, deltaArcsec: (actualDeg - expectedDeg) * 3600 };
}

/** Engine mean ayanamsa vs mean values printed in the Indian Astronomical Ephemeris. */
export function meanAyanamsaVsIae(): AngleCheck[] {
  return publishedAyanamsa().meanAyanamsa.map((r) => {
    const expectedDeg = dmsToDeg(r.dms);
    const actualDeg = meanAyanamsa(instantOfJdTT(r.jdTT));
    return { citedAs: r.citedAs, jdTT: r.jdTT, expectedDeg, actualDeg, deltaArcsec: (actualDeg - expectedDeg) * 3600 };
  });
}

/**
 * Sidereal longitude of Spica: Hipparcos catalogue position moved by its
 * proper motion, precessed and nutated to the true ecliptic and equinox of
 * date with astronomy-engine (the frame of every engine longitude), with or
 * without annual aberration, minus the engine's true Lahiri ayanamsa.
 * Annual parallax (13 mas) is negligible at this precision.
 */
export function spicaSiderealLongitude(ms: number, annualAberration: boolean): number {
  const c = publishedAyanamsa().spicaCatalogue;
  const years = ttDaysSinceJ2000(ms) / 365.25;
  const dec0 = dmsToDeg(c.decDms);
  const dec = dec0 + (c.pmDecMasPerYear * years) / 3.6e6;
  const ra = dmsToDeg(c.raHms) * 15 + (c.pmRaCosDecMasPerYear * years) / 3.6e6 / Math.cos(dec0 * DEG);
  const date = new Date(ms);
  let eqj: A.Vector;
  if (annualAberration) {
    A.DefineStar(A.Body.Star1, ra / 15, dec, 3.26156 / (c.parallaxMas / 1000));
    eqj = A.GeoVector(A.Body.Star1, date, true);
  } else {
    eqj = new A.Vector(
      Math.cos(dec * DEG) * Math.cos(ra * DEG),
      Math.cos(dec * DEG) * Math.sin(ra * DEG),
      Math.sin(dec * DEG),
      A.MakeTime(date),
    );
  }
  return norm360(A.Ecliptic(eqj).elon - trueAyanamsa(ms));
}

/**
 * Spica vs the Swiss Ephemeris documentation. The source states neither the
 * convention (true or apparent position) nor the instant, so the fixture
 * reads each value the way that reproduces it. `oppositeReadingDeltaArcsec`
 * is the error under the other reading (true ↔ apparent): it shows that the
 * agreement depends on that choice, which makes this a consistency check,
 * not an independent validation.
 */
export function spicaVsPublished(): Array<AngleCheck & { annualAberration: boolean; oppositeReadingDeltaArcsec: number }> {
  return publishedAyanamsa().spica.map((r) => {
    const expectedDeg = dmsToDeg(r.dms);
    const ms = instantOfJdTT(r.jdTT);
    const actualDeg = spicaSiderealLongitude(ms, r.annualAberration);
    const oppositeDeg = spicaSiderealLongitude(ms, !r.annualAberration);
    return {
      citedAs: r.citedAs,
      jdTT: r.jdTT,
      annualAberration: r.annualAberration,
      expectedDeg,
      actualDeg,
      oppositeReadingDeltaArcsec: angleDiff(oppositeDeg, expectedDeg) * 3600,
      deltaArcsec: angleDiff(actualDeg, expectedDeg) * 3600,
    };
  });
}

// ---------------------------------------------------------------------------
// Lunar nodes

/**
 * Mean lunar node vs Meeus, Astronomical Algorithms (2nd ed.), Example 22.a:
 * Ω = 11.2531° on 1987-04-10 0h TD. The engine's mean node includes nutation
 * in longitude, which is removed here; TD − UT ≈ 55.2 s in 1987.
 */
export function meanNodeVsMeeus(): { expectedDeg: number; actualDeg: number; deltaDeg: number } {
  const ms = Date.UTC(1987, 3, 10) - 55_200;
  const actualDeg = meanNodeLongitude(ms) - nutationAndObliquity(ms).dpsi;
  return { expectedDeg: 11.2531, actualDeg, deltaDeg: actualDeg - 11.2531 };
}

// ---------------------------------------------------------------------------
// Ascendant and midheaven: property checks with astronomy-engine's own
// horizon transform (no reference fixture, so the register marks them Pinned)

/**
 * Sampling of the ascendant property checks. test/kundli.test.ts draws a new
 * random sample from these ranges on every run; the register draws a seeded
 * sample from the same ranges.
 */
export const ASCENDANT_SAMPLE = {
  fromMs: Date.UTC(1900, 0, 1),
  toMs: Date.UTC(2100, 0, 1),
  /** General check: latitudes uniform in ±85°. */
  maxLatitude: 85,
  runs: 1000,
  /** Runs beyond this latitude count as inside a polar circle (≈ 66.56°)… */
  polarCircle: 66.6,
  /** …and more than this many must be (about 22% of runs are). */
  minPolarRuns: 100,
  /** Polar-circle rule: latitudes uniform in 67°–85°, north or south. */
  polarLatitude: [67, 85] as const,
  polarRuns: 500,
  /** The setting point must have been swapped more often than this, so the rule is exercised. */
  minSwaps: 50,
} as const;

/** Altitude and azimuth of an ecliptic-of-date point by astronomy-engine's horizon transform (independent of src/ascendant.ts). */
export function horizonOfEclipticPoint(lambda: number, ms: number, lat: number, lon: number): A.HorizontalCoordinates {
  const eps = nutationAndObliquity(ms).trueObliquity;
  const ra = (atan2Deg(sinDeg(lambda) * cosDeg(eps), cosDeg(lambda)) + 360) % 360;
  const dec = Math.asin(sinDeg(eps) * sinDeg(lambda)) / DEG;
  return A.Horizon(new Date(ms), new A.Observer(lat, lon, 0), ra / 15, dec);
}

/** The textbook ascendant formula without the polar-circle correction. */
export function textbookAscendant(ms: number, lat: number, lon: number): number {
  const ramc = localSiderealDeg(ms, lon);
  const eps = nutationAndObliquity(ms).trueObliquity;
  return norm360(atan2Deg(cosDeg(ramc), -(sinDeg(ramc) * cosDeg(eps) + tanDeg(lat) * sinDeg(eps))));
}

/** Engine ascendant and midheaven seen through the horizon transform. */
export function ascendantOnHorizon(ms: number, lat: number, lon: number): { altitude: number; azimuth: number; mcSinAzimuth: number } {
  const asc = horizonOfEclipticPoint(tropicalAscendant(ms, lat, lon), ms, lat, lon);
  const mc = horizonOfEclipticPoint(tropicalMidheaven(ms, lon), ms, lat, lon);
  return { altitude: asc.altitude, azimuth: asc.azimuth, mcSinAzimuth: Math.abs(Math.sin(mc.azimuth * DEG)) };
}

export interface PolarAscendantCheck {
  textbookDeg: number;
  textbookAzimuth: number;
  /** The textbook point is west of the meridian (azimuth > 180°), so the engine must give the opposite point. */
  swapped: boolean;
  ascendantDeg: number;
  /** |engine − expected|, degrees; expected = textbook value, + 180° when swapped. */
  deviationDeg: number;
  /** Engine ascendant through the horizon transform. */
  altitude: number;
  azimuth: number;
}

/** The polar-circle rule of src/ascendant.ts (audit CALC-4), checked at one instant and place. */
export function polarAscendantCheck(ms: number, lat: number, lon: number): PolarAscendantCheck {
  const ascendantDeg = tropicalAscendant(ms, lat, lon);
  const textbookDeg = textbookAscendant(ms, lat, lon);
  const textbookAzimuth = horizonOfEclipticPoint(textbookDeg, ms, lat, lon).azimuth;
  const swapped = textbookAzimuth > 180;
  const h = horizonOfEclipticPoint(ascendantDeg, ms, lat, lon);
  return {
    textbookDeg,
    textbookAzimuth,
    swapped,
    ascendantDeg,
    deviationDeg: Math.abs(angleDiff(ascendantDeg, swapped ? textbookDeg + 180 : textbookDeg)),
    altitude: h.altitude,
    azimuth: h.azimuth,
  };
}

/** Audit CALC-4 example: at Tromsø the textbook formula gives the setting point. */
export const TROMSO_ASCENDANT = {
  utc: '2026-01-01T08:44:24Z',
  latitude: 69.65,
  longitude: 18.96,
  textbookDeg: 237.76,
  textbookAzimuth: 194.66,
  ascendantDeg: 57.76,
  azimuth: 14.66,
} as const;

/** The engine on TROMSO_ASCENDANT's instant and place. */
export function tromsoAscendantExample(): { textbookDeg: number; textbookAzimuth: number; ascendantDeg: number; azimuth: number; altitude: number } {
  const { utc, latitude: lat, longitude: lon } = TROMSO_ASCENDANT;
  const ms = Date.parse(utc);
  const textbookDeg = textbookAscendant(ms, lat, lon);
  const ascendantDeg = tropicalAscendant(ms, lat, lon);
  const h = horizonOfEclipticPoint(ascendantDeg, ms, lat, lon);
  return {
    textbookDeg,
    textbookAzimuth: horizonOfEclipticPoint(textbookDeg, ms, lat, lon).azimuth,
    ascendantDeg,
    azimuth: h.azimuth,
    altitude: h.altitude,
  };
}
