import { angleDiff } from './math';

/**
 * Root finding for "when does a monotonically increasing angle reach a target
 * value (mod 360)?" — used for tithi, nakshatra, yoga, karana, sankranti and
 * moon-phase boundaries. The angle functions used (Moon longitude, Moon − Sun
 * elongation, Sun + Moon, Sun longitude) only ever increase, so a crossing is
 * detected when the signed difference to the target changes from negative to
 * non-negative between two samples whose step is small enough that the angle
 * moves well under 90° per step.
 */

export interface CrossingOptions {
  /** Sampling step in ms; must be small enough that the angle moves < 90° per step. */
  stepMs: number;
  /** Give up after searching this far (ms). */
  maxMs: number;
  /** Convergence tolerance in ms (default 500 ms). */
  toleranceMs?: number;
}

function refine(fn: (ms: number) => number, target: number, lo: number, hi: number, tol: number): number {
  // Invariant: diff(lo) < 0 <= diff(hi)
  let a = lo;
  let b = hi;
  while (b - a > tol) {
    const mid = (a + b) / 2;
    if (angleDiff(fn(mid), target) < 0) a = mid;
    else b = mid;
  }
  return (a + b) / 2;
}

/** Next instant strictly after `fromMs` at which `fn` reaches `target`. */
export function findNextCrossing(
  fn: (ms: number) => number,
  target: number,
  fromMs: number,
  opts: CrossingOptions,
): number | null {
  const tol = opts.toleranceMs ?? 500;
  let t0 = fromMs;
  let d0 = angleDiff(fn(t0), target);
  if (d0 === 0) {
    t0 += tol;
    d0 = angleDiff(fn(t0), target);
  }
  const end = fromMs + opts.maxMs;
  while (t0 < end) {
    const t1 = Math.min(t0 + opts.stepMs, end);
    const d1 = angleDiff(fn(t1), target);
    if (d0 < 0 && d1 >= 0 && d1 - d0 < 90) {
      return refine(fn, target, t0, t1, tol);
    }
    t0 = t1;
    d0 = d1;
  }
  return null;
}

/** Most recent instant at or before `fromMs` at which `fn` reached `target`. */
export function findPreviousCrossing(
  fn: (ms: number) => number,
  target: number,
  fromMs: number,
  opts: CrossingOptions,
): number | null {
  const tol = opts.toleranceMs ?? 500;
  let t1 = fromMs;
  let d1 = angleDiff(fn(t1), target);
  const end = fromMs - opts.maxMs;
  while (t1 > end) {
    const t0 = Math.max(t1 - opts.stepMs, end);
    const d0 = angleDiff(fn(t0), target);
    if (d0 < 0 && d1 >= 0 && d1 - d0 < 90) {
      return refine(fn, target, t0, t1, tol);
    }
    t1 = t0;
    d1 = d0;
  }
  return null;
}

/**
 * Segment an increasing angle into equal divisions (e.g. 30 tithis of 12°)
 * and return each division overlapping the window [fromMs, toMs].
 */
export interface AngleSegment {
  /** 0-based division index. */
  index: number;
  startMs: number;
  endMs: number;
}

export function segmentsInWindow(
  fn: (ms: number) => number,
  divisionDeg: number,
  fromMs: number,
  toMs: number,
  opts: CrossingOptions,
): AngleSegment[] {
  const count = Math.round(360 / divisionDeg);
  const segments: AngleSegment[] = [];
  let index = Math.floor(fn(fromMs) / divisionDeg) % count;
  const start = findPreviousCrossing(fn, index * divisionDeg, fromMs, opts);
  if (start === null) throw new Error('Could not locate the start of the current division');
  let startMs = start;
  for (let guard = 0; guard < 64; guard++) {
    const nextIndex = (index + 1) % count;
    const endMs = findNextCrossing(fn, nextIndex * divisionDeg, startMs + 60_000, opts);
    if (endMs === null) throw new Error('Could not locate the end of a division');
    segments.push({ index, startMs, endMs });
    if (endMs >= toMs) break;
    index = nextIndex;
    startMs = endMs;
  }
  return segments;
}
