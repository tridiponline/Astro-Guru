import { z } from 'zod';
import {
  addDays,
  DEFAULT_CRITERIA,
  findMuhurat,
  MAX_SEARCH_DAYS,
  NAKSHATRA_KEYS,
  PERIOD_KEYS,
  PREFERRABLE_PERIODS,
  VARA_KEYS,
  type MuhuratCriteria,
  type MuhuratInput,
  type MuhuratResult,
  type NakshatraKey,
  type PreferrablePeriod,
  type Quality,
  type VaraKey,
} from '@astro-guru/astrology-engine';
import { CivilDateSchema, IanaTimeZoneSchema, TimeOfDaySchema } from './schemas';

/** Periods the planner screens offer to avoid (the full list is accepted by the engine and API). */
export const AVOIDABLE_PERIODS = ['rahu-kaal', 'yamaganda', 'gulika-kaal', 'dur-muhurtam'] as const;

/** Choghadiya choices shown to users, mapped to the qualities the engine keeps. */
export const CHOGHADIYA_FILTERS = {
  favourable: ['auspicious'],
  'not-avoided': ['auspicious', 'neutral'],
  any: [],
} as const satisfies Record<string, readonly Quality[]>;
export type ChoghadiyaFilter = keyof typeof CHOGHADIYA_FILTERS;

export function choghadiyaFilterOf(qualities: readonly Quality[]): ChoghadiyaFilter {
  const set = new Set(qualities);
  if (set.size === 0 || set.size === 3) return 'any';
  if (set.size === 1 && set.has('auspicious')) return 'favourable';
  if (set.size === 2 && set.has('auspicious') && set.has('neutral')) return 'not-avoided';
  // Other combinations are API-only; report them as unrestricted rather than misdescribe them.
  return 'any';
}

/** The default tithi exclusion (Rikta tithis and Amavasya), offered as a single switch in the apps. */
export const RIKTA_AND_AMAVASYA: readonly number[] = DEFAULT_CRITERIA.excludeTithis;

export const MUHURAT_DAY_CHOICES = [7, 14, 30, 60] as const;
export const MUHURAT_MIN_DURATIONS = [15, 30, 45, 60, 90, 120] as const;

/** The planner form both apps show; converted to engine criteria with muhuratFormToCriteria. */
export interface MuhuratForm {
  /** null: today at the place. */
  startDate: string | null;
  days: number;
  timeMode: 'any' | 'between';
  from: string;
  to: string;
  avoid: Array<(typeof AVOIDABLE_PERIODS)[number]>;
  choghadiya: ChoghadiyaFilter;
  skipRikta: boolean;
  skipWeekdays: VaraKey[];
  avoidNakshatras: NakshatraKey[];
  prefer: PreferrablePeriod[];
  minDuration: number;
}

/** Form defaults that reproduce the engine's DEFAULT_CRITERIA. */
export const DEFAULT_MUHURAT_FORM: MuhuratForm = {
  startDate: null,
  days: 14,
  timeMode: 'between',
  from: '06:00',
  to: '21:00',
  avoid: [...AVOIDABLE_PERIODS],
  choghadiya: 'favourable',
  skipRikta: true,
  skipWeekdays: [],
  avoidNakshatras: [],
  prefer: ['abhijit-muhurta'],
  minDuration: 30,
};

export function muhuratFormToCriteria(f: MuhuratForm): MuhuratCriteria {
  return {
    avoidPeriods: [...f.avoid],
    choghadiyaQualities: [...CHOGHADIYA_FILTERS[f.choghadiya]],
    localTimeWindow: f.timeMode === 'between' ? { start: f.from, end: f.to } : null,
    excludeTithis: f.skipRikta ? [...RIKTA_AND_AMAVASYA] : [],
    includeNakshatras: [],
    excludeNakshatras: [...f.avoidNakshatras],
    excludeWeekdays: [...f.skipWeekdays],
    preferPeriods: [...f.prefer],
    minDurationMinutes: f.minDuration,
  };
}

/** The list with the item added (on) or removed (off), without duplicates. */
export function toggled<T>(list: readonly T[], item: T, on: boolean): T[] {
  return on ? [...list.filter((x) => x !== item), item] : list.filter((x) => x !== item);
}

export const MuhuratCriteriaSchema = z
  .object({
    avoidPeriods: z.array(z.enum(PERIOD_KEYS)).max(PERIOD_KEYS.length),
    choghadiyaQualities: z.array(z.enum(['auspicious', 'neutral', 'inauspicious'])).max(3),
    localTimeWindow: z.object({ start: TimeOfDaySchema, end: TimeOfDaySchema }).nullable(),
    excludeTithis: z.array(z.number().int().min(1).max(30)).max(30),
    includeNakshatras: z.array(z.enum(NAKSHATRA_KEYS)).max(27),
    excludeNakshatras: z.array(z.enum(NAKSHATRA_KEYS)).max(27),
    excludeWeekdays: z.array(z.enum(VARA_KEYS)).max(7),
    preferPeriods: z.array(z.enum(PREFERRABLE_PERIODS)).max(PREFERRABLE_PERIODS.length),
    minDurationMinutes: z.number().int().min(1).max(1440),
  })
  .partial();

export const MuhuratRequestSchema = z.object({
  startDate: CivilDateSchema.refine((d) => d >= '1900-01-01' && d <= '2100-12-31', 'Dates from 1900 to 2100 are supported'),
  days: z.number().int().min(1).max(MAX_SEARCH_DAYS),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  timeZone: IanaTimeZoneSchema,
  criteria: MuhuratCriteriaSchema.optional(),
  riseSet: z.enum(['upper-limb-refracted', 'center-unrefracted']).optional(),
});
export type MuhuratRequest = z.infer<typeof MuhuratRequestSchema>;

/**
 * Runs findMuhurat a few days at a time, yielding between chunks so a UI
 * stays responsive. Results are identical to a single call: each Hindu day
 * is searched independently.
 */
export async function searchMuhurat(
  input: MuhuratInput,
  opts: { chunkDays?: number; onProgress?: (done: number, total: number) => void; signal?: AbortSignal } = {},
): Promise<MuhuratResult> {
  const chunk = Math.max(1, opts.chunkDays ?? 5);
  const parts: MuhuratResult[] = [];
  for (let done = 0; done < input.days; done += chunk) {
    opts.signal?.throwIfAborted();
    parts.push(findMuhurat({ ...input, startDate: addDays(input.startDate, done), days: Math.min(chunk, input.days - done) }));
    opts.onProgress?.(Math.min(done + chunk, input.days), input.days);
    await new Promise((r) => setTimeout(r, 0));
  }
  const first = parts[0];
  if (!first) return findMuhurat(input); // days < 1: let the engine report the RangeError
  return {
    ...first,
    windows: parts.flatMap((p) => p.windows),
    skippedDays: parts.flatMap((p) => p.skippedDays),
    method: { ...first.method, panchang: parts.find((p) => p.method.panchang)?.method.panchang ?? null },
  };
}

export type { MuhuratCriteria };
