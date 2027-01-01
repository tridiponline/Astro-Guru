import { hinduDayBounds } from '../panchang/dayBoundaries';
import { computePanchang, type Panchang, type PanchangOptions, type TimedPeriod } from '../panchang/panchang';
import { brahmaMuhurta, type PeriodKey } from '../panchang/periods';
import type { ChoghadiyaKey, NakshatraKey, Quality, TithiKey, VaraKey } from '../panchang/tables';
import type { GeoLocation } from '../riseSet';
import { MS_PER_DAY } from '../math';
import { addDays, localDateExists, toLocalIso, utcOffsetStretches } from '../time';
import { assertValidPlaceAndDate } from '../validate';
import { contains, intersect, normalize, splitAt, subtract, type Span } from './intervals';
import { tithiNumbersInGroup } from './tables';

/** Periods the planner can prefer (score) — never required. */
export const PREFERRABLE_PERIODS = ['abhijit-muhurta', 'vijaya-muhurta', 'brahma-muhurta'] as const satisfies readonly PeriodKey[];
export type PreferrablePeriod = (typeof PREFERRABLE_PERIODS)[number];

export interface MuhuratCriteria {
  /** Periods excluded outright. */
  avoidPeriods: PeriodKey[];
  /** Choghadiya qualities allowed; an empty list means no Choghadiya restriction. */
  choghadiyaQualities: Quality[];
  /** Local clock window, "HH:MM": the times the local clock reads from start to end; end ≤ start crosses midnight (equal: all day). null = any time. */
  localTimeWindow: { start: string; end: string } | null;
  /** Tithi numbers 1–30 to exclude. */
  excludeTithis: number[];
  /** If non-empty, only these nakshatras are allowed. */
  includeNakshatras: NakshatraKey[];
  excludeNakshatras: NakshatraKey[];
  /** Weekdays (of the sunrise-to-sunrise Hindu day) to skip. */
  excludeWeekdays: VaraKey[];
  /** Periods that add to a window's score when overlapped. */
  preferPeriods: PreferrablePeriod[];
  /** Shortest continuous window to report. */
  minDurationMinutes: number;
}

export const DEFAULT_CRITERIA: MuhuratCriteria = {
  avoidPeriods: ['rahu-kaal', 'yamaganda', 'gulika-kaal', 'dur-muhurtam'],
  choghadiyaQualities: ['auspicious'],
  localTimeWindow: { start: '06:00', end: '21:00' },
  // Rikta tithis and Amavasya: the most widely stated general rule for beginnings.
  excludeTithis: [...tithiNumbersInGroup('rikta'), 30],
  includeNakshatras: [],
  excludeNakshatras: [],
  excludeWeekdays: [],
  preferPeriods: ['abhijit-muhurta'],
  minDurationMinutes: 30,
};

export type MuhuratFactor = { kind: 'period'; key: PreferrablePeriod } | { kind: 'choghadiya'; key: ChoghadiyaKey; quality: Quality };

/** A stretch with uniform Panchang attributes. */
export interface MuhuratSegment {
  start: string;
  end: string;
  choghadiya: { key: ChoghadiyaKey; quality: Quality } | null;
  tithi: { key: TithiKey; number: number; paksha: 'shukla' | 'krishna' };
  nakshatra: NakshatraKey;
  /** Preferred features present throughout the segment. */
  factors: MuhuratFactor[];
  /** 1 per preferred period overlapped + 1 for an auspicious Choghadiya. */
  score: number;
}

/** A maximal continuous stretch that satisfies every criterion. */
export interface MuhuratWindow {
  /** Hindu day (sunrise-based) the window belongs to. */
  date: string;
  vara: VaraKey;
  start: string;
  end: string;
  durationMinutes: number;
  segments: MuhuratSegment[];
  bestScore: number;
}

export interface MuhuratInput {
  startDate: string;
  days: number;
  location: GeoLocation;
  timeZone: string;
  criteria?: Partial<MuhuratCriteria>;
  options?: PanchangOptions;
}

/**
 * Why a day was not searched. The first three are polar cases taken from the
 * Panchang's warnings: no sunrise; a sunrise but no sunset within 24 h (the
 * midnight sun begins); a sunset but no sunrise within 24 h after it (the
 * polar night begins). Without a next sunrise the day has no complete span
 * to search, and its night periods cannot be checked. `date-not-in-zone`: the
 * zone's clock skipped the date (Pacific/Apia 2011-12-30), so it has no day.
 */
export const MUHURAT_SKIP_REASONS = ['no-sunrise', 'no-sunset-after-sunrise', 'no-next-sunrise', 'date-not-in-zone', 'weekday-excluded'] as const;
export type MuhuratSkipReason = (typeof MUHURAT_SKIP_REASONS)[number];

export interface MuhuratResult {
  windows: MuhuratWindow[];
  criteria: MuhuratCriteria;
  /** Days not searched (polar days, or a weekday the criteria exclude), with the reason. */
  skippedDays: Array<{ date: string; reason: MuhuratSkipReason }>;
  method: {
    /** Keys of the documented rules applied (display text lives in @astro-guru/i18n under muhurat.rule.*). */
    rules: MuhuratRuleKey[];
    /** Score = preferred periods overlapped + 1 for an auspicious Choghadiya; ranks, never predicts. */
    scoring: 'preferred-count';
    panchang: Panchang['method'] | null;
  };
}

/**
 * hindu-day: search runs sunrise to next sunrise in the place's zone.
 * period-tables: avoided periods use the daily Panchang's traditional tables.
 * choghadiya-table: Amrit/Shubh/Labh auspicious, Char neutral, Udveg/Rog/Kaal inauspicious.
 * abhijit-wednesday: Abhijit is not credited on Wednesdays.
 * exact-transitions: tithi/nakshatra filters use the exact change instants.
 * brahma-before-next-sunrise: the Brahma Muhurta inside a day's search span is
 *   the 14th of 15 muhurtas of that day's own night (sunset → next sunrise);
 *   it is the one preferred or avoided. When the next date's Panchang begins at
 *   that next sunrise (always, outside the polar regions) it lists the same
 *   muhurta as its Brahma Muhurta, and both show the same times.
 */
export const MUHURAT_RULES = ['hindu-day', 'period-tables', 'choghadiya-table', 'abhijit-wednesday', 'exact-transitions', 'brahma-before-next-sunrise'] as const;
export type MuhuratRuleKey = (typeof MUHURAT_RULES)[number];

const CHOGHADIYA_QUALITIES: readonly Quality[] = ['auspicious', 'neutral', 'inauspicious'];

export const MAX_SEARCH_DAYS = 62;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function ms(iso: string): number {
  return Date.parse(iso);
}

function spansOf<T extends { start: string; end: string }>(items: T[], keep: (x: T) => boolean = () => true): Span[] {
  return items.filter(keep).map((x) => ({ start: ms(x.start), end: ms(x.end) }));
}

/**
 * The instants in [from, to) at which the local clock reads a time inside the
 * window: from `start` (included) to `end` (excluded), across midnight when
 * end ≤ start (equal: the whole day). Worked out on each stretch of constant
 * UTC offset, where the clock is the instant plus the offset, so
 * daylight-saving days are exact (audit TEST-5): when the clock skips the
 * start (02:05 on a day it jumps from 02:00 to 03:00) the window begins at the
 * jump, when it skips the end the window ends at the jump, and a clock time
 * that occurs twice (the repeated hour) is inside the window both times.
 */
function clockWindows(window: { start: string; end: string }, from: number, to: number, timeZone: string): Span[] {
  const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
  const startMs = minutes(window.start) * 60_000;
  const lengthMs = ((minutes(window.end) - minutes(window.start) + 1440) % 1440 || 1440) * 60_000;
  const out: Span[] = [];
  for (const piece of utcOffsetStretches(from, to, timeZone)) {
    // Local clock days (in ms of clock time) that can reach into this piece.
    const firstDay = Math.floor((piece.start + piece.offsetMs) / MS_PER_DAY) - 1;
    const lastDay = Math.floor((piece.end + piece.offsetMs) / MS_PER_DAY);
    for (let d = firstDay; d <= lastDay; d++) {
      const start = d * MS_PER_DAY + startMs - piece.offsetMs;
      const span = { start: Math.max(start, piece.start), end: Math.min(start + lengthMs, piece.end) };
      if (span.end > span.start) out.push(span);
    }
  }
  return normalize(out);
}

/**
 * The Brahma Muhurta inside a Hindu day's search span: the 14th of the 15
 * muhurtas of the day's own night, sunset → next sunrise (audit CALC-3). The
 * Panchang lists each date's Brahma Muhurta before that date's sunrise, so
 * when the next date begins at this day's next sunrise (the two are then the
 * same instant, see hinduDayBounds) its value is taken, and the planner and
 * that date's Panchang show the same times. Otherwise the night is divided
 * here: near the midnight sun the next sunrise can fall on the same civil date
 * (Vardø, 2026-05-14: 23:56) and the next date has no sunrise at all.
 */
function brahmaMuhurtaInSpan(p: Panchang, next: Panchang, input: MuhuratInput): TimedPeriod {
  const listed = next.sun.sunrise === p.sun.nextSunrise ? next.periods.find((x) => x.key === 'brahma-muhurta') : undefined;
  if (listed) return listed;
  // The day is searched only when it has a sunset and a next sunrise.
  const b = hinduDayBounds(p.date, input.timeZone, input.location, input.options?.riseSet, { previousSunset: false });
  const own = brahmaMuhurta(b.sunset!, b.nextSunrise!);
  return { key: own.key, quality: own.quality, start: toLocalIso(own.startMs, input.timeZone), end: toLocalIso(own.endMs, input.timeZone) };
}

function validate(c: MuhuratCriteria, input: MuhuratInput) {
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > MAX_SEARCH_DAYS) {
    throw new RangeError(`days must be an integer from 1 to ${MAX_SEARCH_DAYS}`);
  }
  assertValidPlaceAndDate({ date: input.startDate, location: input.location, timeZone: input.timeZone });
  if (c.localTimeWindow && (!TIME_RE.test(c.localTimeWindow.start) || !TIME_RE.test(c.localTimeWindow.end))) {
    throw new RangeError('localTimeWindow times must be HH:MM');
  }
  if (c.excludeTithis.some((n) => !Number.isInteger(n) || n < 1 || n > 30)) throw new RangeError('excludeTithis must be numbers 1–30');
  if (!(c.minDurationMinutes >= 1 && c.minDurationMinutes <= 24 * 60)) throw new RangeError('minDurationMinutes must be 1–1440');
}

/**
 * Searches consecutive Hindu days for windows that satisfy every criterion.
 * Hard criteria remove time; preferences only score what remains. Every
 * window carries the attributes that justify it, so the result can be
 * explained line by line.
 */
export function findMuhurat(input: MuhuratInput): MuhuratResult {
  const criteria: MuhuratCriteria = { ...DEFAULT_CRITERIA, ...input.criteria };
  validate(criteria, input);
  const windows: MuhuratWindow[] = [];
  const skippedDays: MuhuratResult['skippedDays'] = [];
  let panchangMethod: Panchang['method'] | null = null;
  // No restriction when the list is empty or names all three qualities. Counting entries is
  // not enough: the API accepts repeats, and ['auspicious' ×3] must still restrict (audit TEST-5).
  const allQualities = criteria.choghadiyaQualities.length === 0 || CHOGHADIYA_QUALITIES.every((q) => criteria.choghadiyaQualities.includes(q));
  const usesBrahma = criteria.preferPeriods.includes('brahma-muhurta') || criteria.avoidPeriods.includes('brahma-muhurta');
  // The next date's Panchang (needed for Brahma Muhurta) is kept for the next iteration.
  let cached: Panchang | null = null;
  const panchangFor = (date: string): Panchang =>
    cached?.date === date ? cached : computePanchang({ date, location: input.location, timeZone: input.timeZone, options: input.options });

  for (let i = 0; i < input.days; i++) {
    const date = addDays(input.startDate, i);
    if (!localDateExists(date, input.timeZone)) {
      skippedDays.push({ date, reason: 'date-not-in-zone' });
      continue;
    }
    const p = panchangFor(date);
    panchangMethod ??= p.method;
    if (!p.sun.sunrise || !p.sun.sunset || !p.sun.nextSunrise) {
      const reason = !p.sun.sunrise ? 'no-sunrise' : !p.sun.sunset ? 'no-sunset-after-sunrise' : 'no-next-sunrise';
      skippedDays.push({ date, reason });
      continue;
    }
    if (criteria.excludeWeekdays.includes(p.vara.key)) {
      skippedDays.push({ date, reason: 'weekday-excluded' });
      continue;
    }
    const day: Span = { start: ms(p.sun.sunrise), end: ms(p.sun.nextSunrise) };
    // Periods of this Hindu day. The Panchang's own Brahma Muhurta lies before
    // its sunrise, outside the span; the one inside it ends the day's night.
    let periods = p.periods.filter((x) => x.key !== 'brahma-muhurta');
    if (usesBrahma) {
      cached = panchangFor(addDays(date, 1));
      periods = [...periods, brahmaMuhurtaInSpan(p, cached, input)];
    }
    let allowed: Span[] = [day];

    if (!allQualities) allowed = intersect(allowed, spansOf(p.choghadiya, (c) => criteria.choghadiyaQualities.includes(c.quality)));
    allowed = subtract(allowed, spansOf(periods, (x) => criteria.avoidPeriods.includes(x.key)));
    if (criteria.localTimeWindow) allowed = intersect(allowed, clockWindows(criteria.localTimeWindow, day.start, day.end, input.timeZone));
    if (criteria.excludeTithis.length) allowed = subtract(allowed, spansOf(p.tithi, (x) => criteria.excludeTithis.includes(x.number)));
    if (criteria.includeNakshatras.length) allowed = intersect(allowed, spansOf(p.nakshatra, (x) => criteria.includeNakshatras.includes(x.key)));
    if (criteria.excludeNakshatras.length) allowed = subtract(allowed, spansOf(p.nakshatra, (x) => criteria.excludeNakshatras.includes(x.key)));
    allowed = normalize(allowed);
    if (allowed.length === 0) continue;

    const preferred = periods.filter((x) => (criteria.preferPeriods as string[]).includes(x.key) && x.note !== 'not-observed-on-wednesday');
    const boundaries = [p.choghadiya, preferred, p.tithi, p.nakshatra].flatMap((list) => list.flatMap((x) => [ms(x.start), ms(x.end)]));

    for (const run of allowed) {
      if (run.end - run.start < criteria.minDurationMinutes * 60_000) continue;
      const segments = splitAt([run], boundaries).map((s): MuhuratSegment => {
        const mid = (s.start + s.end) / 2;
        const ch = p.choghadiya.find((c) => contains({ start: ms(c.start), end: ms(c.end) }, mid)) ?? null;
        const t = p.tithi.find((x) => contains({ start: ms(x.start), end: ms(x.end) }, mid)) ?? p.tithi[0]!;
        const n = p.nakshatra.find((x) => contains({ start: ms(x.start), end: ms(x.end) }, mid)) ?? p.nakshatra[0]!;
        const factors: MuhuratFactor[] = preferred
          .filter((x) => contains({ start: ms(x.start), end: ms(x.end) }, mid))
          .map((x) => ({ kind: 'period', key: x.key as PreferrablePeriod }));
        if (ch?.quality === 'auspicious') factors.push({ kind: 'choghadiya', key: ch.key, quality: ch.quality });
        return {
          start: toLocalIso(s.start, input.timeZone),
          end: toLocalIso(s.end, input.timeZone),
          choghadiya: ch ? { key: ch.key, quality: ch.quality } : null,
          tithi: { key: t.key, number: t.number, paksha: t.paksha },
          nakshatra: n.key,
          factors,
          score: factors.length,
        };
      });
      windows.push({
        date,
        vara: p.vara.key,
        start: toLocalIso(run.start, input.timeZone),
        end: toLocalIso(run.end, input.timeZone),
        durationMinutes: Math.round((run.end - run.start) / 60_000),
        segments,
        bestScore: Math.max(...segments.map((s) => s.score)),
      });
    }
  }

  return {
    windows,
    criteria,
    skippedDays,
    method: {
      rules: [...MUHURAT_RULES],
      scoring: 'preferred-count',
      panchang: panchangMethod,
    },
  };
}

/** Windows ordered best first (score, then length, then earliest). */
export function rankWindows(windows: MuhuratWindow[]): MuhuratWindow[] {
  return [...windows].sort((a, b) => b.bestScore - a.bestScore || b.durationMinutes - a.durationMinutes || a.start.localeCompare(b.start));
}
