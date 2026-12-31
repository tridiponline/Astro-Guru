import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DateTime } from 'luxon';
import { angleDiff } from '../../src/math';

const DIR = fileURLToPath(new URL('../fixtures/reference/', import.meta.url));

export function loadFixture<T>(name: string): T {
  return JSON.parse(readFileSync(join(DIR, name), 'utf8')) as T;
}

export type HorizonsRow = [jdUt: number, lon: number, lat: number];

export interface HorizonsInstantsFixture {
  bodies: Array<{ body: string; rows: HorizonsRow[] }>;
}
export interface HorizonsHourlyFixture {
  windows: Array<{ window: string; body: 'sun' | 'moon'; rows: HorizonsRow[] }>;
}
export interface UsnoPhen {
  phen: string;
  time: string | null;
}
export interface UsnoRiseSetFixture {
  records: Array<{ location: string; date: string; tzOffsetHours: number; sun: UsnoPhen[]; moon: UsnoPhen[] }>;
}
export interface UsnoPhasesFixture {
  years: Array<{ year: number; phasedata: Array<{ year: number; month: number; day: number; time: string; phase: string }> }>;
}
export interface UsnoSeasonsFixture {
  years: Array<{ year: number; data: Array<{ year: number; month: number; day: number; time: string; phenom: string }> }>;
}

export function jdToMs(jd: number): number {
  return (jd - 2440587.5) * 86_400_000;
}

/** UTC ms for a USNO local "HH:MM" on `date` at a fixed offset in hours. */
export function usnoLocalToMs(date: string, hhmm: string, offsetHours: number): number {
  const sign = offsetHours < 0 ? '-' : '+';
  const abs = Math.abs(offsetHours);
  const h = Math.floor(abs);
  const m = Math.round((abs - h) * 60);
  const off = `${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return DateTime.fromISO(`${date}T${hhmm}:00${off}`, { setZone: true }).toMillis();
}

/**
 * Interpolate an angle series sampled at uniform steps (4-point Lagrange on
 * unwrapped angles). Accurate to well under an arcsecond for hourly Moon data.
 */
export function interpolateAngle(rows: HorizonsRow[], ms: number): number {
  const times = rows.map((r) => jdToMs(r[0]));
  const first = times[0]!;
  const step = times[1]! - first;
  const i = Math.floor((ms - first) / step);
  const i0 = Math.min(Math.max(i - 1, 0), rows.length - 4);
  const xs: number[] = [];
  const ys: number[] = [];
  let prev = rows[i0]![1];
  for (let k = 0; k < 4; k++) {
    const row = rows[i0 + k]!;
    const unwrapped = k === 0 ? row[1] : prev + angleDiff(row[1], prev);
    xs.push(times[i0 + k]!);
    ys.push(unwrapped);
    prev = unwrapped;
  }
  let result = 0;
  for (let a = 0; a < 4; a++) {
    let term = ys[a]!;
    for (let b = 0; b < 4; b++) if (b !== a) term *= (ms - xs[b]!) / (xs[a]! - xs[b]!);
    result += term;
  }
  return ((result % 360) + 360) % 360;
}

export interface ErrorStats {
  count: number;
  maxAbs: number;
  meanAbs: number;
  worst?: string;
}

export function stats(errors: Array<{ value: number; label: string }>): ErrorStats {
  let maxAbs = 0;
  let worst: string | undefined;
  let sum = 0;
  for (const e of errors) {
    const a = Math.abs(e.value);
    sum += a;
    if (a > maxAbs) {
      maxAbs = a;
      worst = e.label;
    }
  }
  return { count: errors.length, maxAbs, meanAbs: errors.length ? sum / errors.length : 0, worst };
}
