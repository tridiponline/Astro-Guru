/**
 * "At a glance" summary for the Today screen: what is in force now, what
 * changes next and the key times of the day. It only selects and sorts
 * engine output (docs/DESIGN.md §4.1); it calculates nothing.
 */
import type { Panchang, Quality, TimedPeriod } from '@astro-guru/astrology-engine';

export interface GlanceItem {
  kind: 'period' | 'choghadiya' | 'hora';
  /** PeriodKey, ChoghadiyaKey, or the hora lord (Graha). */
  key: string;
  quality?: Quality;
  start: string;
  end: string;
  note?: string;
}

export type GlanceEvent =
  | {
      kind: 'period' | 'choghadiya' | 'tithi' | 'nakshatra';
      edge: 'begins' | 'ends';
      key: string;
      quality?: Quality;
      paksha?: 'shukla' | 'krishna';
    }
  | { kind: 'sunrise' | 'sunset' };

export interface Glance {
  now: GlanceItem[];
  next: { at: string; events: GlanceEvent[] } | null;
  keyTimes: TimedPeriod[];
}

const KEY_TIME_PERIODS = new Set(['rahu-kaal', 'abhijit-muhurta']);
/** Events this close to the earliest change are reported together. */
const SAME_CHANGE_MS = 60_000;
const KIND_ORDER = ['period', 'choghadiya', 'tithi', 'nakshatra', 'sunrise', 'sunset'] as const;

const ms = (iso: string) => Date.parse(iso);
const contains = (x: { start: string; end: string }, t: number) => ms(x.start) <= t && t < ms(x.end);

function dedupe<T extends { start: string }>(items: T[], id: (x: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((x) => {
    const k = `${id(x)}@${ms(x.start)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

interface Candidate {
  t: number;
  iso: string;
  event: GlanceEvent;
}

function edgeRank(e: GlanceEvent): number {
  if (e.kind === 'sunrise' || e.kind === 'sunset') return 2;
  return e.edge === 'ends' ? 0 : 1;
}

/**
 * @param p      Panchang of the day shown.
 * @param nowMs  The current instant, or null when the day shown is not today.
 * @param prev   Panchang of the previous day; pass it only when the day shown
 *               is today and `nowMs` is before its sunrise, so the night
 *               Choghadiya and Hora still running come from the day before.
 */
export function glance(p: Panchang, nowMs: number | null, prev?: Panchang | null): Glance {
  const hasSun = p.sun.sunrise !== null && p.warnings.length === 0;
  const keyTimes = hasSun ? p.periods.filter((x) => KEY_TIME_PERIODS.has(x.key)) : [];
  if (nowMs === null) return { now: [], next: null, keyTimes };

  const beforeSunrise = hasSun && p.sun.sunrise !== null && nowMs < ms(p.sun.sunrise);
  const usePrev = beforeSunrise && prev != null;

  const periods = usePrev ? dedupe([...prev.periods, ...p.periods], (x) => x.key) : p.periods;
  const choghadiya = usePrev ? dedupe([...prev.choghadiya, ...p.choghadiya], (x) => `${x.part}:${x.key}`) : p.choghadiya;
  const hora = usePrev ? dedupe([...prev.hora, ...p.hora], (x) => `${x.part}:${x.number}`) : p.hora;
  const tithi = usePrev ? dedupe([...prev.tithi, ...p.tithi], (x) => x.key) : p.tithi;
  const nakshatra = usePrev ? dedupe([...prev.nakshatra, ...p.nakshatra], (x) => x.key) : p.nakshatra;

  const now: GlanceItem[] = [];
  for (const x of periods) {
    if (!contains(x, nowMs)) continue;
    const item: GlanceItem = { kind: 'period', key: x.key, quality: x.quality, start: x.start, end: x.end };
    if (x.note) item.note = x.note;
    now.push(item);
  }
  const chog = choghadiya.find((x) => contains(x, nowMs));
  if (chog) now.push({ kind: 'choghadiya', key: chog.key, quality: chog.quality, start: chog.start, end: chog.end });
  const h = hora.find((x) => contains(x, nowMs));
  if (h) now.push({ kind: 'hora', key: h.lord, start: h.start, end: h.end });

  const limit = p.sun.nextSunrise ? ms(p.sun.nextSunrise) : Number.POSITIVE_INFINITY;
  const candidates: Candidate[] = [];
  const add = (iso: string | null, event: GlanceEvent) => {
    if (!iso) return;
    const t = ms(iso);
    if (t > nowMs && t <= limit) candidates.push({ t, iso, event });
  };
  for (const x of periods) {
    add(x.start, { kind: 'period', edge: 'begins', key: x.key, quality: x.quality });
    add(x.end, { kind: 'period', edge: 'ends', key: x.key, quality: x.quality });
  }
  for (const x of choghadiya) add(x.start, { kind: 'choghadiya', edge: 'begins', key: x.key, quality: x.quality });
  tithi.forEach((x, i) => {
    const following = tithi[i + 1];
    if (following) add(x.end, { kind: 'tithi', edge: 'begins', key: following.key, paksha: following.paksha });
  });
  nakshatra.forEach((x, i) => {
    const following = nakshatra[i + 1];
    if (following) add(x.end, { kind: 'nakshatra', edge: 'begins', key: following.key });
  });
  if (beforeSunrise) add(p.sun.sunrise, { kind: 'sunrise' });
  add(p.sun.sunset, { kind: 'sunset' });
  add(p.sun.nextSunrise, { kind: 'sunrise' });

  if (candidates.length === 0) return { now, next: null, keyTimes };
  const first = candidates.reduce((a, b) => (b.t < a.t ? b : a));
  const events = candidates
    .map((c, index) => ({ ...c, index }))
    .filter((c) => c.t - first.t <= SAME_CHANGE_MS)
    .sort(
      (a, b) =>
        edgeRank(a.event) - edgeRank(b.event) ||
        KIND_ORDER.indexOf(a.event.kind) - KIND_ORDER.indexOf(b.event.kind) ||
        a.t - b.t ||
        a.index - b.index,
    )
    .map((c) => c.event);
  return { now, next: { at: first.iso, events }, keyTimes };
}
