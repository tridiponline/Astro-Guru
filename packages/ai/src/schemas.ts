import { z } from 'zod';
import { GRAHAS, KUNDLI_WARNINGS, NAKSHATRA_KEYS, RASHI_KEYS } from '@astro-guru/astrology-engine';
import { CivilDateSchema, LANGUAGES, PlaceSchema } from '@astro-guru/domain';

/**
 * What a client may send to the companion. Everything about the sky is
 * either recomputed on the server (the Panchang, from place and date) or
 * arrives as engine keys and numbers (a chart the person chose to share), so
 * no free text other than the conversation itself reaches the prompt.
 */

export const COMPANION_LIMITS = {
  /** Messages per request (user and assistant turns together). */
  maxMessages: 24,
  maxUserChars: 2000,
  /** Assistant turns are echoed back by the client, so they are bounded too. */
  maxAssistantChars: 6000,
  maxTotalChars: 40_000,
} as const;

export const CompanionMessageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: z.string().trim().min(1).max(COMPANION_LIMITS.maxUserChars) }),
  z.object({ role: z.literal('assistant'), content: z.string().min(1).max(COMPANION_LIMITS.maxAssistantChars) }),
]);
export type CompanionMessage = z.infer<typeof CompanionMessageSchema>;

const Rashi = z.enum(RASHI_KEYS);
const Nakshatra = z.enum(NAKSHATRA_KEYS);
const Graha = z.enum(GRAHAS);
const Degree = z.number().min(0).lt(30);
const Day = CivilDateSchema;

const PointSchema = z.object({
  rashi: Rashi,
  degreeInSign: Degree,
  nakshatra: Nakshatra,
  pada: z.number().int().min(1).max(4),
  navamsa: Rashi,
});

const PeriodSchema = z.object({ lord: Graha, start: Day, end: Day });

/** A birth chart reduced to what the companion needs: no name, birth date, time or place. */
export const ChartContextSchema = z.object({
  timeKnown: z.boolean(),
  ascendant: PointSchema.nullable(),
  grahas: z
    .array(PointSchema.extend({ graha: Graha, house: z.number().int().min(1).max(12).nullable(), retrograde: z.boolean() }))
    .length(GRAHAS.length),
  /** Houses counted from the ascendant, or from the Moon's sign when the time is unknown. */
  housesFrom: z.enum(['ascendant', 'moon']),
  houses: z.array(z.object({ number: z.number().int().min(1).max(12), rashi: Rashi, lord: Graha, grahas: z.array(Graha) })).length(12),
  moonDayRange: z.object({ rashis: z.array(Rashi).min(1).max(3), nakshatras: z.array(Nakshatra).min(1).max(4) }).nullable(),
  dasha: z
    .object({
      moonNakshatra: Nakshatra,
      balanceYears: z.number().min(0).max(20),
      mahadashas: z.array(PeriodSchema).min(1).max(10),
      current: z.object({ mahadasha: PeriodSchema, antardasha: PeriodSchema.nullable() }).nullable(),
    })
    .nullable(),
  warnings: z.array(z.enum(KUNDLI_WARNINGS)).max(KUNDLI_WARNINGS.length),
  method: z.object({ nodes: z.enum(['mean', 'true']), dashaYearDays: z.number().positive() }),
});
export type ChartContext = z.infer<typeof ChartContextSchema>;

export const CompanionSettingsSchema = z.object({
  lunarMonthSystem: z.enum(['amanta', 'purnimanta']),
  riseSet: z.enum(['upper-limb-refracted', 'center-unrefracted']),
});
export type CompanionSettings = z.infer<typeof CompanionSettingsSchema>;

export const CompanionRequestSchema = z
  .object({
    locale: z.enum(LANGUAGES),
    /** The civil date the person is asking about, at `place`. */
    date: CivilDateSchema.refine((d) => d >= '1900-01-01' && d <= '2100-12-31', 'Dates from 1900 to 2100 are supported'),
    place: PlaceSchema,
    settings: CompanionSettingsSchema,
    chart: ChartContextSchema.nullable().default(null),
    messages: z.array(CompanionMessageSchema).min(1).max(COMPANION_LIMITS.maxMessages),
  })
  .refine((r) => r.messages[0]?.role === 'user' && r.messages[r.messages.length - 1]?.role === 'user', {
    message: 'The conversation must start and end with a user message',
    path: ['messages'],
  })
  .refine((r) => r.messages.reduce((n, m) => n + m.content.length, 0) <= COMPANION_LIMITS.maxTotalChars, {
    message: 'The conversation is too long; start a new one',
    path: ['messages'],
  });
export type CompanionRequest = z.infer<typeof CompanionRequestSchema>;
export type CompanionRequestInput = z.input<typeof CompanionRequestSchema>;
