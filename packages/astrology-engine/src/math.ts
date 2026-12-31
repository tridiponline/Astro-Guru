/** Small numeric helpers shared by the engine. All angles are in degrees. */

export const DEG = Math.PI / 180;
export const MS_PER_DAY = 86_400_000;
export const MS_PER_MINUTE = 60_000;

/** Normalize an angle to the half-open range [0, 360). */
export function norm360(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r === 360 ? 0 : r;
}

/** Signed smallest difference a − b, in the range (−180, 180]. */
export function angleDiff(a: number, b: number): number {
  let d = norm360(a - b);
  if (d > 180) d -= 360;
  return d;
}

export function sinDeg(x: number): number {
  return Math.sin(x * DEG);
}
export function cosDeg(x: number): number {
  return Math.cos(x * DEG);
}
export function tanDeg(x: number): number {
  return Math.tan(x * DEG);
}
export function atan2Deg(y: number, x: number): number {
  return Math.atan2(y, x) / DEG;
}

/** Index into an array that must contain the element (throws otherwise). */
export function at<T>(arr: readonly T[], index: number): T {
  const v = arr[index];
  if (v === undefined) {
    throw new RangeError(`index ${index} out of range (length ${arr.length})`);
  }
  return v;
}

/** Positive modulo for integers. */
export function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/** Format decimal degrees as D°M′S″ (used in method/provenance strings). */
export function formatDms(deg: number): string {
  const sign = deg < 0 ? '-' : '';
  let rest = Math.abs(deg);
  let d = Math.floor(rest);
  rest = (rest - d) * 60;
  let m = Math.floor(rest);
  let s = Math.round((rest - m) * 60 * 100) / 100;
  if (s >= 60) {
    s -= 60;
    m += 1;
  }
  if (m >= 60) {
    m -= 60;
    d += 1;
  }
  return `${sign}${d}°${String(m).padStart(2, '0')}′${s.toFixed(2).padStart(5, '0')}″`;
}
