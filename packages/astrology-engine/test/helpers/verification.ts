/**
 * Comparisons of engine output with the stored reference fixtures. The
 * accuracy tests assert on these results, and
 * scripts/verification-register.ts prints the same numbers into
 * docs/CALCULATION_VERIFICATION.md, so the register and the tests cannot
 * disagree about what was measured or what tolerance applies.
 */
import * as A from 'astronomy-engine';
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
import { angleDiff, DEG, norm360 } from '../../src/math';
import { computePanchang } from '../../src/panchang/panchang';
import { riseSetOnLocalDay } from '../../src/riseSet';
import { REFERENCE_LOCATIONS } from '../fixtures/reference-plan';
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
  transitionSeconds: 20,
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
