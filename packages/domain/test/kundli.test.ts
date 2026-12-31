import { describe, expect, it } from 'vitest';
import { computeKundli, RASHI_KEYS } from '@astro-guru/astrology-engine';
import { CHART_SIZE, chartCells, currentPeriod, kundliInputFor, labelRows, PreferencesSchema, defaultPreferences, type Point } from '../src';

/** Ray casting; points on an edge count as outside, so anchors must sit strictly inside. */
function inside([x, y]: Point, polygon: readonly Point[]): boolean {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function area(polygon: readonly Point[]): number {
  let a = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) a += (polygon[j]![0] + polygon[i]![0]) * (polygon[j]![1] - polygon[i]![1]);
  return Math.abs(a / 2);
}

const placements = [
  { graha: 'sun' as const, rashi: 'dhanu' as const, retrograde: false },
  { graha: 'saturn' as const, rashi: 'mesha' as const, retrograde: true },
  { graha: 'moon' as const, rashi: 'dhanu' as const, retrograde: false },
];

describe('chart geometry', () => {
  for (const style of ['north', 'south'] as const) {
    it(`${style}: 12 cells tile the chart, anchors inside their own cell, every graha placed once`, () => {
      const cells = chartCells(style, 'tula', placements);
      expect(cells).toHaveLength(12);
      const total = cells.reduce((s, c) => s + area(c.polygon), 0);
      // North fills the square; south leaves the 2×2 centre for a caption.
      expect(total).toBe(style === 'north' ? CHART_SIZE ** 2 : (CHART_SIZE ** 2 * 12) / 16);
      for (const c of cells) {
        expect(inside(c.center, c.polygon), `${style} ${c.rashi} center`).toBe(true);
        expect(inside(c.numberAt, c.polygon), `${style} ${c.rashi} number`).toBe(true);
        for (const [x, y] of c.polygon) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(CHART_SIZE);
        }
      }
      expect(cells.flatMap((c) => c.grahas.map((g) => g.graha)).sort()).toEqual(['moon', 'saturn', 'sun']);
      expect(cells.find((c) => c.isFirstHouse)!.rashi).toBe('tula');
      expect(cells.find((c) => c.rashi === 'mesha')!.house).toBe(7);
      expect(cells.find((c) => c.rashi === 'mesha')!.grahas).toEqual([{ graha: 'saturn', retrograde: true }]);
    });
  }

  it('north: houses run 1–12 anticlockwise from the top diamond, labelled with sign numbers', () => {
    const cells = chartCells('north', 'tula', []);
    expect(cells.map((c) => c.house)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(cells.map((c) => c.number)).toEqual([7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5, 6]);
    // Top diamond above the centre, 4th house on the left, 7th below, 10th on the right.
    expect(cells[0]!.center[1]).toBeLessThan(CHART_SIZE / 2);
    expect(cells[3]!.center[0]).toBeLessThan(CHART_SIZE / 2);
    expect(cells[6]!.center[1]).toBeGreaterThan(CHART_SIZE / 2);
    expect(cells[9]!.center[0]).toBeGreaterThan(CHART_SIZE / 2);
  });

  it('south: signs are fixed, Pisces top-left and Aries next to it, numbered by house', () => {
    const cells = chartCells('south', 'karka', []);
    const at = (rashi: string) => cells.find((c) => c.rashi === rashi)!;
    expect(at('meena').polygon[0]).toEqual([0, 0]);
    expect(at('mesha').polygon[0]).toEqual([CHART_SIZE / 4, 0]);
    expect(at('karka').number).toBe(1);
    expect(at('simha').number).toBe(2);
    expect(RASHI_KEYS.map((r) => at(r).house)).toEqual([10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('splits labels into short rows', () => {
    expect(labelRows(['a', 'b', 'c'])).toEqual([['a', 'b'], ['c']]);
    expect(labelRows([])).toEqual([]);
  });
});

describe('profile → engine input', () => {
  const place = { name: 'Delhi', latitude: 28.6139, longitude: 77.209, timeZone: 'Asia/Kolkata' };

  it('passes the time only when it is known, and the node preference', () => {
    const known = kundliInputFor({ date: '2000-01-01', time: '12:00', timeAccuracy: 'approximate', place }, { nodeType: 'true' });
    expect(known).toMatchObject({ time: '12:00', timeAccuracy: 'approximate', timeZone: 'Asia/Kolkata', options: { nodeType: 'true' } });
    const unknown = kundliInputFor({ date: '2000-01-01', time: null, timeAccuracy: 'unknown', place }, { nodeType: 'mean' });
    expect(unknown.time).toBeNull();
    expect(computeKundli(unknown).ascendant).toBeNull();
  });

  it('finds the running period', () => {
    const k = computeKundli(kundliInputFor({ date: '2000-01-01', time: '12:00', timeAccuracy: 'exact', place }, { nodeType: 'mean' }));
    const now = Date.parse('2026-01-15T00:00:00Z');
    const maha = currentPeriod(k.dasha!.mahadashas, now)!;
    expect(Date.parse(maha.start)).toBeLessThanOrEqual(now);
    expect(currentPeriod(maha.antardashas!, now)).not.toBeNull();
    expect(currentPeriod(k.dasha!.mahadashas, Date.parse('1800-01-01T00:00:00Z'))).toBeNull();
  });
});

describe('chartStyle preference', () => {
  it('defaults for documents saved before it existed', () => {
    const { chartStyle: _omit, ...old } = defaultPreferences();
    expect(PreferencesSchema.parse(old).chartStyle).toBe('north');
  });
});
