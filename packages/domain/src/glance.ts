import type { Panchang, Quality, TimedPeriod } from '@astro-guru/astrology-engine';

/**
 * "At a glance" summary of a Panchang day: what is in force now, what changes
 * next and the key times. It only selects and sorts engine output; nothing
 * here calculates a time.
 */

export interface GlanceItem {
  kind: 'period' | 'choghadiya' | 'hora';
  /** PeriodKey, ChoghadiyaKey, or the Graha ruling the hora. */
  key: string;
  quality?: Quality;
  start: string;
  end: string;
  note?: string;
}

export type GlanceEvent =
  | { kind: 'period' | 'choghadiya' | 'tithi' | 'nakshatra'; edge: 'begins' | 'ends'; key: string; quality?: Quality; paksha?: 'shukla' | 'krishna' }
  | { kind: 'sunrise' | 'sunset' };

export interface Glance {
  now: GlanceItem[];
  next: { at: string; events: GlanceEvent[] } | null;
  keyTimes: TimedPeriod[];
}

const KEY_TIMES: ReadonlySet<string> = new Set(['rahu-kaal', 'abhijit-muhurta']);
/** Events this close to the first one are reported together. */
const SAME_MOMENT_MS = 60_000;
const KIND_ORDER = ['period', 'choghadiya', 'tithi', 'nakshatra', 'sunrise', 'sunset'] as const;

const ms = (iso: string) => Date.parse(iso);
const contains = (x: { start: string; end: string }, t: number) => ms(x.start) <= t && t < ms(x.end);

/** Items of both days, earlier day first, each listed once (the same item can appear on both days). */
function merged<T extends { start: string }>(prev: readonly T[], today: readonly T[], id: (x: T) => string): T[] {
  const seen = new Set<string>();
  return [...prev, ...today].filter((x) => {
    const k = id(x);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * The glance for a day. `nowMs` is null for any date but today. Pass `prev`
 * (the previous day's Panchang) only when the date is today and it is before
 * sunrise: the night choghadiya and hora of the previous day are then still
 * in force.
 */
export function glance(p: Panchang, nowMs: number | null, prev?: Panchang | null): Glance {
  const keyTimes = p.periods.filter((x) => KEY_TIMES.has(x.key));
  if (nowMs === null) return { now: [], next: null, keyTimes };

  const beforeSunrise = !!prev && p.sun.sunrise !== null && nowMs < ms(p.sun.sunrise);
  const periods = beforeSunrise ? merged(prev.periods, p.periods, (x) => `${x.key}|${x.start}`) : p.periods;
  const choghadiya = beforeSunrise ? merged(prev.choghadiya, p.choghadiya, (x) => x.start) : p.choghadiya;
  const hora = beforeSunrise ? merged(prev.hora, p.hora, (x) => x.start) : p.hora;
  const tithi = beforeSunrise ? merged(prev.tithi, p.tithi, (x) => `${x.key}|${x.start}`) : p.tithi;
  const nakshatra = beforeSunrise ? merged(prev.nakshatra, p.nakshatra, (x) => `${x.key}|${x.start}`) : p.nakshatra;

  const now: GlanceItem[] = [];
  for (const x of periods) {
    if (contains(x, nowMs)) now.push({ kind: 'period', key: x.key, quality: x.quality, start: x.start, end: x.end, ...(x.note ? { note: x.note } : {}) });
  }
  const chog = choghadiya.find((x) => contains(x, nowMs));
  if (chog) now.push({ kind: 'choghadiya', key: chog.key, quality: chog.quality, start: chog.start, end: chog.end });
  const h = hora.find((x) => contains(x, nowMs));
  if (h) now.push({ kind: 'hora', key: h.lord, start: h.start, end: h.end });

  // Hora changes are not candidates: they come every hour and would hide the changes people plan around.
  const candidates: Array<{ at: string; event: GlanceEvent }> = [];
  for (const x of periods) {
    candidates.push({ at: x.start, event: { kind: 'period', edge: 'begins', key: x.key, quality: x.quality } });
    candidates.push({ at: x.end, event: { kind: 'period', edge: 'ends', key: x.key, quality: x.quality } });
  }
  for (const x of choghadiya) candidates.push({ at: x.start, event: { kind: 'choghadiya', edge: 'begins', key: x.key, quality: x.quality } });
  tithi.forEach((x, i) => {
    const following = tithi[i + 1];
    if (following) candidates.push({ at: x.end, event: { kind: 'tithi', edge: 'begins', key: following.key, paksha: following.paksha } });
  });
  nakshatra.forEach((x, i) => {
    const following = nakshatra[i + 1];
    if (following) candidates.push({ at: x.end, event: { kind: 'nakshatra', edge: 'begins', key: following.key } });
  });
  if (p.sun.sunrise) candidates.push({ at: p.sun.sunrise, event: { kind: 'sunrise' } });
  if (p.sun.sunset) candidates.push({ at: p.sun.sunset, event: { kind: 'sunset' } });
  if (p.sun.nextSunrise) candidates.push({ at: p.sun.nextSunrise, event: { kind: 'sunrise' } });

  const limit = p.sun.nextSunrise ? ms(p.sun.nextSunrise) : Infinity;
  const upcoming = candidates.filter((c) => ms(c.at) > nowMs && ms(c.at) <= limit);
  if (upcoming.length === 0) return { now, next: null, keyTimes };

  const first = upcoming.reduce((a, b) => (ms(b.at) < ms(a.at) ? b : a));
  const edgeRank = (e: GlanceEvent) => ('edge' in e && e.edge === 'ends' ? 0 : 1);
  const events = upcoming
    .filter((c) => ms(c.at) - ms(first.at) <= SAME_MOMENT_MS)
    .map((c, i) => ({ ...c, i }))
    .sort((a, b) => edgeRank(a.event) - edgeRank(b.event) || KIND_ORDER.indexOf(a.event.kind) - KIND_ORDER.indexOf(b.event.kind) || a.i - b.i)
    .map((c) => c.event);
  return { now, next: { at: first.at, events }, keyTimes };
}
