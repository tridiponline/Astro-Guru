/**
 * Downloads independent reference data used by the accuracy tests and writes
 * it to test/fixtures/reference/*.json with full provenance.
 *
 *   NODE_USE_ENV_PROXY=1 npx tsx scripts/fetch-reference.ts
 *   (or: npm run fixtures:refresh from the repo root)
 *   Append usno, usno-polar, usno-polar-edges, horizons or moon-node to fetch one group only.
 *
 * Sources:
 * - US Naval Observatory Astronomical Applications API (aa.usno.navy.mil):
 *   sun/moon rise and set, moon phases, equinoxes and solstices.
 * - NASA/JPL Horizons API (ssd.jpl.nasa.gov), ephemeris DE441: geocentric
 *   apparent ecliptic-of-date longitudes (QUANTITIES=31), and the Moon's
 *   geocentric osculating elements (ascending node) on the J2000 ecliptic.
 *
 * Tests read only the stored JSON; they never access the network.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DateTime } from 'luxon';
import * as A from 'astronomy-engine';
import {
  REFERENCE_DATES,
  REFERENCE_LOCATIONS,
  HORIZONS_BODIES,
  HORIZONS_INSTANTS_UTC,
  HOURLY_WINDOWS,
  POLAR_EDGE_DATES,
  POLAR_EDGE_LOCATIONS,
  POLAR_TRANSITION_DATES,
  POLAR_TRANSITION_LOCATION_ID,
  type ReferenceLocation,
} from '../test/fixtures/reference-plan';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'reference');
const USER_AGENT = 'astro-guru-reference-fixtures/1.0';

async function getText(url: string): Promise<string> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.text();
    } catch (err) {
      if (attempt === 4) throw err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  throw new Error('unreachable');
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function write(name: string, payload: unknown): void {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, name), JSON.stringify(payload, null, 1) + '\n');
  console.log(`wrote ${name}`);
}

interface UsnoPhen {
  phen: string;
  time: string;
}

async function fetchUsnoOneDay(loc: ReferenceLocation, date: string) {
  const noon = DateTime.fromISO(`${date}T12:00`, { zone: loc.timeZone });
  const tzHours = noon.offset / 60;
  const url = `https://aa.usno.navy.mil/api/rstt/oneday?date=${date}&coords=${loc.latitude},${loc.longitude}&tz=${tzHours}&dst=false`;
  const json = JSON.parse(await getText(url)) as {
    properties: { data: { sundata?: UsnoPhen[]; moondata?: UsnoPhen[] } };
  };
  const data = json.properties.data;
  return {
    location: loc.id,
    date,
    tzOffsetHours: tzHours,
    url,
    sun: data.sundata ?? [],
    moon: data.moondata ?? [],
  };
}

async function fetchUsnoRiseSet() {
  const records = [];
  for (const loc of REFERENCE_LOCATIONS) {
    for (const date of REFERENCE_DATES) {
      records.push(await fetchUsnoOneDay(loc, date));
      await sleep(150);
    }
    console.log(`USNO rise/set: ${loc.id}`);
  }
  return records;
}

async function fetchUsnoPolarTransitions() {
  const loc = REFERENCE_LOCATIONS.find((l) => l.id === POLAR_TRANSITION_LOCATION_ID);
  if (!loc) throw new Error(`No reference location ${POLAR_TRANSITION_LOCATION_ID}`);
  const records = [];
  for (const date of POLAR_TRANSITION_DATES) {
    records.push(await fetchUsnoOneDay(loc, date));
    await sleep(150);
  }
  console.log(`USNO polar transitions: ${loc.id} (${records.length} dates)`);
  return records;
}

async function fetchUsnoPolarEdges() {
  const records = [];
  for (const loc of POLAR_EDGE_LOCATIONS) {
    for (const date of POLAR_EDGE_DATES[loc.id] ?? []) {
      records.push(await fetchUsnoOneDay(loc, date));
      await sleep(150);
    }
    console.log(`USNO polar edges: ${loc.id}`);
  }
  return records;
}

function writePolarTransitions(name: string, records: Awaited<ReturnType<typeof fetchUsnoPolarTransitions>>, retrievedAt: string) {
  write(name, {
    source: 'US Naval Observatory, Astronomical Applications API v4 (rstt/oneday)',
    convention: 'Upper limb on sea-level horizon with standard refraction; times local (tz offset given, dst=false), rounded to the minute; every Rise and Set on the date is listed in order',
    retrievedAt,
    records,
  });
}

async function fetchUsnoPhasesAndSeasons(years: number[]) {
  const phases = [];
  const seasons = [];
  for (const year of years) {
    const pUrl = `https://aa.usno.navy.mil/api/moon/phases/year?year=${year}`;
    const p = JSON.parse(await getText(pUrl)) as { phasedata: unknown[] };
    phases.push({ year, url: pUrl, phasedata: p.phasedata });
    const sUrl = `https://aa.usno.navy.mil/api/seasons?year=${year}&tz=0&dst=false`;
    const s = JSON.parse(await getText(sUrl)) as { data: unknown[] };
    seasons.push({ year, url: sUrl, data: s.data });
    await sleep(150);
  }
  return { phases, seasons };
}

function horizonsUrl(params: Record<string, string>): string {
  const q = Object.entries({
    format: 'json',
    OBJ_DATA: "'NO'",
    MAKE_EPHEM: "'YES'",
    EPHEM_TYPE: "'OBSERVER'",
    CENTER: "'500@399'",
    QUANTITIES: "'31'",
    TIME_TYPE: "'UT'",
    CAL_FORMAT: "'JD'",
    CSV_FORMAT: "'YES'",
    ...params,
  })
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `https://ssd.jpl.nasa.gov/api/horizons.api?${q}`;
}

/** Parse the CSV block between $$SOE and $$EOE: [jdUt, eclipticLon, eclipticLat]. */
function parseHorizons(result: string): Array<[number, number, number]> {
  const start = result.indexOf('$$SOE');
  const end = result.indexOf('$$EOE');
  if (start < 0 || end < 0) throw new Error(`Unexpected Horizons response:\n${result.slice(0, 2000)}`);
  return result
    .slice(start + 5, end)
    .trim()
    .split('\n')
    .map((line) => {
      const cols = line.split(',').map((c) => c.trim());
      const nums = cols.filter((c) => c !== '' && !Number.isNaN(Number(c))).map(Number);
      const [jd, lon, lat] = nums;
      if (jd === undefined || lon === undefined || lat === undefined) throw new Error(`Bad Horizons row: ${line}`);
      return [jd, lon, lat] as [number, number, number];
    });
}

function jdFromIso(iso: string): number {
  return DateTime.fromISO(iso, { zone: 'utc' }).toMillis() / 86_400_000 + 2440587.5;
}

async function fetchHorizonsInstants() {
  const jds = HORIZONS_INSTANTS_UTC.map(jdFromIso);
  const out = [];
  for (const body of HORIZONS_BODIES) {
    const url = horizonsUrl({
      COMMAND: `'${body.command}'`,
      TLIST: `'${jds.map((j) => j.toFixed(6)).join(' ')}'`,
      TLIST_TYPE: "'JD'",
    });
    const json = JSON.parse(await getText(url)) as { result: string };
    const rows = parseHorizons(json.result);
    out.push({ body: body.id, command: body.command, url, rows });
    console.log(`Horizons instants: ${body.id} (${rows.length} rows)`);
    await sleep(500);
  }
  return out;
}

async function fetchHorizonsHourly() {
  const out = [];
  for (const w of HOURLY_WINDOWS) {
    for (const body of HORIZONS_BODIES.filter((b) => b.id === 'sun' || b.id === 'moon')) {
      const url = horizonsUrl({
        COMMAND: `'${body.command}'`,
        START_TIME: `'${w.start}'`,
        STOP_TIME: `'${w.stop}'`,
        STEP_SIZE: "'1 h'",
      });
      const json = JSON.parse(await getText(url)) as { result: string };
      const rows = parseHorizons(json.result);
      out.push({ window: w.id, body: body.id, url, rows });
      console.log(`Horizons hourly: ${w.id} ${body.id} (${rows.length} rows)`);
      await sleep(500);
    }
  }
  return out;
}

/**
 * Moon (301) osculating elements relative to the geocentre on the ICRF/J2000
 * ecliptic. Horizons takes element times in TDB only, so each UTC instant is
 * converted with astronomy-engine's ΔT model; the test converts back the same
 * way, so the model's error cancels.
 */
async function fetchHorizonsMoonNode() {
  const instants = HORIZONS_INSTANTS_UTC.map((iso) => {
    const t = A.MakeTime(new Date(iso));
    return { utc: iso, jdTdb: t.tt + 2451545.0 };
  });
  const q = Object.entries({
    format: 'json',
    OBJ_DATA: "'NO'",
    MAKE_EPHEM: "'YES'",
    EPHEM_TYPE: "'ELEMENTS'",
    COMMAND: "'301'",
    CENTER: "'500@399'",
    REF_PLANE: "'ECLIPTIC'",
    REF_SYSTEM: "'ICRF'",
    TIME_TYPE: "'TDB'",
    CSV_FORMAT: "'YES'",
    TLIST_TYPE: "'JD'",
    TLIST: `'${instants.map((i) => i.jdTdb.toFixed(8)).join(' ')}'`,
  })
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  const url = `https://ssd.jpl.nasa.gov/api/horizons.api?${q}`;
  const { result } = JSON.parse(await getText(url)) as { result: string };
  const start = result.indexOf('$$SOE');
  const end = result.indexOf('$$EOE');
  if (start < 0 || end < 0) throw new Error(`Unexpected Horizons response:\n${result.slice(0, 2000)}`);
  const header = result.slice(0, start).trim().split('\n').at(-2)!.split(',').map((c) => c.trim());
  const omCol = header.indexOf('OM');
  const inCol = header.indexOf('IN');
  if (omCol < 0 || inCol < 0) throw new Error(`No OM/IN column in header: ${header.join('|')}`);
  const rows = result
    .slice(start + 5, end)
    .trim()
    .split('\n')
    .map((line, i) => {
      const cols = line.split(',').map((c) => c.trim());
      return { utc: instants[i]!.utc, jdTdb: Number(cols[0]), nodeLongitudeDeg: Number(cols[omCol]), inclinationDeg: Number(cols[inCol]) };
    });
  if (rows.length !== instants.length) throw new Error(`Expected ${instants.length} rows, got ${rows.length}`);
  return { url, rows };
}

async function main() {
  const retrievedAt = new Date().toISOString();
  const only = process.argv[2];

  if (!only || only === 'usno' || only === 'usno-polar') {
    writePolarTransitions('usno-rise-set-polar-transitions.json', await fetchUsnoPolarTransitions(), retrievedAt);
  }

  if (!only || only === 'usno' || only === 'usno-polar' || only === 'usno-polar-edges') {
    writePolarTransitions('usno-rise-set-polar-edges.json', await fetchUsnoPolarEdges(), retrievedAt);
  }

  if (!only || only === 'usno') {
    const riseSet = await fetchUsnoRiseSet();
    write('usno-rise-set.json', {
      source: 'US Naval Observatory, Astronomical Applications API v4 (rstt/oneday)',
      convention: 'Upper limb on sea-level horizon with standard refraction; times local (tz offset given, dst=false), rounded to the minute',
      retrievedAt,
      records: riseSet,
    });
    const { phases, seasons } = await fetchUsnoPhasesAndSeasons([2025, 2026, 2027]);
    write('usno-moon-phases.json', {
      source: 'US Naval Observatory, Astronomical Applications API v4 (moon/phases/year); times UT, rounded to the minute',
      retrievedAt,
      years: phases,
    });
    write('usno-seasons.json', {
      source: 'US Naval Observatory, Astronomical Applications API v4 (seasons); times UT, rounded to the minute',
      retrievedAt,
      years: seasons,
    });
  }

  if (!only || only === 'horizons') {
    const instants = await fetchHorizonsInstants();
    const hourly = await fetchHorizonsHourly();
    write('horizons-longitudes.json', {
      source: 'NASA/JPL Horizons API, DE441; observer = geocentric (500@399); QUANTITIES=31 (apparent ecliptic-of-date lon/lat); TIME_TYPE=UT',
      rowFormat: ['jdUT', 'eclipticLongitudeDeg', 'eclipticLatitudeDeg'],
      retrievedAt,
      bodies: instants,
    });
    write('horizons-hourly.json', {
      source: 'NASA/JPL Horizons API, DE441; observer = geocentric (500@399); QUANTITIES=31; hourly samples, TIME_TYPE=UT',
      rowFormat: ['jdUT', 'eclipticLongitudeDeg', 'eclipticLatitudeDeg'],
      retrievedAt,
      windows: hourly,
    });
  }

  if (!only || only === 'moon-node') {
    const { url, rows } = await fetchHorizonsMoonNode();
    write('horizons-moon-node.json', {
      source: 'NASA/JPL Horizons API, DE441; Moon (301) osculating elements, centre 500@399, REF_PLANE=ECLIPTIC, REF_SYSTEM=ICRF (J2000 ecliptic and equinox), TIME_TYPE=TDB',
      note: 'jdTdb was computed from each UTC instant with astronomy-engine ΔT; OM is the longitude of the ascending node of the osculating orbit',
      url,
      retrievedAt,
      rows,
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
