import { z } from 'zod';
import { GRAHAS, KUNDLI_WARNINGS, NAKSHATRA_KEYS, RASHI_KEYS } from '@astro-guru/astrology-engine';
import { CivilDateSchema, LANGUAGES, PlaceSchema } from '@astro-guru/domain';

/**
 * What a client may send to the companion. Everything about the sky is
 * either recomputed on the server (the Panchang, from place and date) or
 * arrives as engine keys and numbers (a chart the person chose to share).
 * The only free text that reaches the prompt is the conversation itself; the
 * place's name is replaced by a catalog name or coordinates (grounding.ts).
 */

/**
 * Version of the notice shown before the first question to an AI model; raise
 * it when what is shared, or what the notice says about it, changes.
 * 2: a chart's positions reveal the birth date and time to within minutes.
 */
export const COMPANION_CONSENT_VERSION = 2;

export const COMPANION_LIMITS = {
  /** Messages per request (user and assistant turns together). */
  maxMessages: 24,
  maxUserChars: 2000,
  /** Assistant turns are echoed back by the client, so they are bounded too. */
  maxAssistantChars: 6000,
  maxTotalChars: 40_000,
} as const;

/**
 * Conversation text cannot open or close the prompt's data block: anything
 * shaped like an `<app_data>` tag is defused before it reaches a model.
 */
export const defuseTags = (s: string) => s.replace(/<\s*(\/?)\s*app_data\b/gi, '‹$1app_data');

export const CompanionMessageSchema = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: z.string().trim().min(1).max(COMPANION_LIMITS.maxUserChars).transform(defuseTags) }),
  z.object({
    role: z.literal('assistant'),
    content: z.string().min(1).max(COMPANION_LIMITS.maxAssistantChars),
    /**
     * The server's signature of a reply it streamed (see the `done` event).
     * The server only accepts earlier replies it wrote itself, so a client
     * cannot put words in the companion's mouth.
     */
    signature: z.string().min(1).max(128),
  }),
]);
export type CompanionMessage = z.infer<typeof CompanionMessageSchema>;

const Rashi = z.enum(RASHI_KEYS);
const Nakshatra = z.enum(NAKSHATRA_KEYS);
const Graha = z.enum(GRAHAS);
/**
 * Positions in a shared chart are whole degrees within the sign, and dasha
 * dates are year and month: all an explanation needs. This does not hide the
 * birth moment: the boundaries of degrees, padas and navamsas still narrow
 * the birth time to minutes (measured: 10 s to 4 min for six charts; audit
 * AI-M1), which the consent notice and the chart note say. Finer values from
 * older clients are cut here, so the server never passes them on.
 */
const Degree = z
  .number()
  .min(0)
  .lt(30)
  .transform((d) => Math.floor(d));
const Month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/, 'Expected YYYY-MM')
  .transform((s) => s.slice(0, 7));

const PointSchema = z.object({
  rashi: Rashi,
  degreeInSign: Degree,
  nakshatra: Nakshatra,
  pada: z.number().int().min(1).max(4),
  navamsa: Rashi,
});

const PeriodSchema = z.object({ lord: Graha, start: Month, end: Month });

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
  .refine((r) => r.messages.every((m, i) => m.role === (i % 2 === 0 ? 'user' : 'assistant')) && r.messages.length % 2 === 1, {
    message: 'The conversation must alternate, starting and ending with a user message',
    path: ['messages'],
  })
  .refine((r) => r.messages.reduce((n, m) => n + m.content.length, 0) <= COMPANION_LIMITS.maxTotalChars, {
    message: 'The conversation is too long; start a new one',
    path: ['messages'],
  });
export type CompanionRequest = z.infer<typeof CompanionRequestSchema>;
export type CompanionRequestInput = z.input<typeof CompanionRequestSchema>;

/** Why someone reports a reply (Google Play requires in-app reporting of AI-generated content). */
export const REPORT_REASONS = ['frightening', 'harmful', 'inaccurate', 'offensive', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/**
 * A report about one reply. It carries the question and the reply (so the
 * operator can review them) and the reply's signature, so only replies this
 * server actually wrote can be reported.
 */
export const CompanionReportSchema = z.object({
  reason: z.enum(REPORT_REASONS),
  note: z.string().trim().max(500).default(''),
  question: z.string().trim().min(1).max(COMPANION_LIMITS.maxUserChars).transform(defuseTags),
  reply: z.string().min(1).max(COMPANION_LIMITS.maxAssistantChars),
  signature: z.string().min(1).max(128),
  model: z.string().trim().max(100).default(''),
  locale: z.enum(LANGUAGES),
});
export type CompanionReport = z.infer<typeof CompanionReportSchema>;
export type CompanionReportInput = z.input<typeof CompanionReportSchema>;
