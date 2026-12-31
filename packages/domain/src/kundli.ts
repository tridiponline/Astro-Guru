import { RASHI_KEYS, type Graha, type KundliInput, type NodeType, type RashiKey } from '@astro-guru/astrology-engine';
import type { BirthDetails } from './schemas';

/** Engine input for a stored birth profile. */
export function kundliInputFor(birth: BirthDetails, opts: { nodeType: NodeType }): KundliInput {
  return {
    date: birth.date,
    time: birth.timeAccuracy === 'unknown' ? null : birth.time,
    timeAccuracy: birth.timeAccuracy === 'approximate' ? 'approximate' : 'exact',
    timeZone: birth.place.timeZone,
    location: { latitude: birth.place.latitude, longitude: birth.place.longitude },
    options: { nodeType: opts.nodeType },
  };
}

export const CHART_STYLES = ['north', 'south'] as const;
export type ChartStyle = (typeof CHART_STYLES)[number];

/** Chart drawing area is CHART_SIZE × CHART_SIZE user units. */
export const CHART_SIZE = 400;

export type Point = readonly [number, number];

export interface ChartPlacement {
  graha: Graha;
  rashi: RashiKey;
  retrograde: boolean;
}

export interface ChartCell {
  rashi: RashiKey;
  /** House counted from the first-house sign. */
  house: number;
  polygon: readonly Point[];
  /** Where the occupants are written. */
  center: Point;
  /** Where the sign number (north) or house number (south) is written. */
  numberAt: Point;
  /** The number to write there: sign number 1–12 (north) or house number (south). */
  number: number;
  isFirstHouse: boolean;
  grahas: Array<{ graha: Graha; retrograde: boolean }>;
}

const S = CHART_SIZE;
const H = S / 2;
const Q = S / 4;

/**
 * North Indian chart: houses are fixed (1st house the top diamond, counted
 * anticlockwise) and each house shows its sign number.
 */
const NORTH: ReadonlyArray<{ polygon: Point[]; center: Point; inner: Point }> = [
  { polygon: [[H, 0], [3 * Q, Q], [H, H], [Q, Q]], center: [H, Q - 8], inner: [H, H] },
  { polygon: [[0, 0], [H, 0], [Q, Q]], center: [Q, 30], inner: [Q, Q] },
  { polygon: [[0, 0], [Q, Q], [0, H]], center: [32, Q], inner: [Q, Q] },
  { polygon: [[0, H], [Q, Q], [H, H], [Q, 3 * Q]], center: [Q - 8, H], inner: [H, H] },
  { polygon: [[0, H], [Q, 3 * Q], [0, S]], center: [32, 3 * Q], inner: [Q, 3 * Q] },
  { polygon: [[0, S], [Q, 3 * Q], [H, S]], center: [Q, S - 30], inner: [Q, 3 * Q] },
  { polygon: [[H, S], [Q, 3 * Q], [H, H], [3 * Q, 3 * Q]], center: [H, 3 * Q + 8], inner: [H, H] },
  { polygon: [[H, S], [3 * Q, 3 * Q], [S, S]], center: [3 * Q, S - 30], inner: [3 * Q, 3 * Q] },
  { polygon: [[S, S], [3 * Q, 3 * Q], [S, H]], center: [S - 32, 3 * Q], inner: [3 * Q, 3 * Q] },
  { polygon: [[S, H], [3 * Q, 3 * Q], [H, H], [3 * Q, Q]], center: [3 * Q + 8, H], inner: [H, H] },
  { polygon: [[S, H], [3 * Q, Q], [S, 0]], center: [S - 32, Q], inner: [3 * Q, Q] },
  { polygon: [[S, 0], [3 * Q, Q], [H, 0]], center: [3 * Q, 30], inner: [3 * Q, Q] },
];

/** South Indian chart: signs are fixed (Pisces top-left, then clockwise); grid column and row per sign from Aries. */
const SOUTH_CELLS: readonly Point[] = [
  [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [3, 3], [2, 3], [1, 3], [0, 3], [0, 2], [0, 1], [0, 0],
];

const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * Cells to draw for a chart whose 1st house is `firstRashi` (the ascendant
 * sign, or the Moon's sign for a Chandra chart). Pure geometry, shared by the
 * web (SVG) and mobile (react-native-svg) renderers.
 */
export function chartCells(style: ChartStyle, firstRashi: RashiKey, placements: readonly ChartPlacement[]): ChartCell[] {
  const first = RASHI_KEYS.indexOf(firstRashi);
  const occupants = (rashi: RashiKey) => placements.filter((p) => p.rashi === rashi).map(({ graha, retrograde }) => ({ graha, retrograde }));
  if (style === 'north') {
    return NORTH.map((h, i) => {
      const signIndex = (first + i) % 12;
      const rashi = RASHI_KEYS[signIndex]!;
      return {
        rashi,
        house: i + 1,
        polygon: h.polygon,
        center: h.center,
        numberAt: lerp(h.center, h.inner, i % 3 === 0 ? 0.62 : 0.66),
        number: signIndex + 1,
        isFirstHouse: i === 0,
        grahas: occupants(rashi),
      };
    });
  }
  return RASHI_KEYS.map((rashi, signIndex) => {
    const [col, row] = SOUTH_CELLS[signIndex]!;
    const x = col * Q;
    const y = row * Q;
    const house = ((signIndex - first + 12) % 12) + 1;
    return {
      rashi,
      house,
      polygon: [[x, y], [x + Q, y], [x + Q, y + Q], [x, y + Q]],
      center: [x + Q / 2, y + Q / 2 + 6],
      numberAt: [x + 12, y + 16],
      number: house,
      isFirstHouse: house === 1,
      grahas: occupants(rashi),
    };
  });
}

/** Occupant labels in rows of at most `perRow`, so they fit the narrow North Indian triangles. */
export function labelRows<T>(items: readonly T[], perRow = 2): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += perRow) rows.push(items.slice(i, i + perRow));
  return rows;
}

/** The dasha period running at an instant, if any. */
export function currentPeriod<P extends { start: string; end: string }>(periods: readonly P[], nowMs: number): P | null {
  return periods.find((p) => Date.parse(p.start) <= nowMs && nowMs < Date.parse(p.end)) ?? null;
}
