import { z } from 'zod';
import { IANAZone, DateTime } from 'luxon';
import { NAKSHATRA_KEYS, PREFERRABLE_PERIODS, RASHI_KEYS, TITHI_KEYS, VARA_KEYS, type PeriodKey } from '@astro-guru/astrology-engine';

/**
 * Data contracts shared by web, mobile and API. Everything persisted or sent
 * over the network is validated with these schemas.
 */

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const HHMM_OPT_SS = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export const TimeOfDaySchema = z.string().regex(HHMM, 'Expected HH:MM (24-hour)');

/**
 * IANA zone names only ("Area/Location" or UTC). Runtimes also accept legacy
 * abbreviations such as "IST", which are ambiguous (India, Israel, Ireland),
 * so those are rejected.
 */
const IANA_NAME = /^(UTC|[A-Za-z]+(\/[A-Za-z0-9_+\-]+)+)$/;
export const IanaTimeZoneSchema = z
  .string()
  .refine((tz) => IANA_NAME.test(tz) && IANAZone.isValidZone(tz), 'Unknown or ambiguous time zone; use an IANA name such as Asia/Kolkata');

export const CivilDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD')
  .refine((d) => DateTime.fromISO(d).isValid, 'Invalid calendar date');

export const PlaceSchema = z.object({
  name: z.string().trim().min(1).max(120),
  region: z.string().max(120).optional(),
  /** ISO 3166-1 alpha-2 country code. */
  countryCode: z.string().length(2).optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  timeZone: IanaTimeZoneSchema,
  /** GeoNames id when picked from the catalog. */
  geonameId: z.number().int().positive().optional(),
});
export type Place = z.infer<typeof PlaceSchema>;
/**
 * A place inside the stored app document. Unlike `PlaceSchema` (used for
 * request input, where unknown keys are dropped) it keeps fields a newer app
 * version added; see "Compatibility" above `AppDataSchema`.
 */
export const StoredPlaceSchema = PlaceSchema.loose();

export const BirthDetailsSchema = z
  .looseObject({
    date: CivilDateSchema.refine((d) => d >= '1800-01-01' && d <= '2100-12-31', 'Birth dates from 1800 to 2100 are supported'),
    /** Local clock time at the birth place; null when unknown. */
    time: z.string().regex(HHMM_OPT_SS, 'Expected HH:MM or HH:MM:SS').nullable(),
    timeAccuracy: z.enum(['exact', 'approximate', 'unknown']),
    place: StoredPlaceSchema,
  })
  .refine((b) => (b.time === null) === (b.timeAccuracy === 'unknown'), {
    message: 'Time must be empty exactly when accuracy is "unknown"',
    path: ['time'],
  });
export type BirthDetails = z.infer<typeof BirthDetailsSchema>;

export const ProfileSchema = z.looseObject({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(80),
  relation: z.enum(['self', 'family', 'friend', 'other']),
  birth: BirthDetailsSchema.nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const LANGUAGES = ['en', 'hi'] as const;
export type Language = (typeof LANGUAGES)[number];

export const PreferencesSchema = z.looseObject({
  language: z.enum(LANGUAGES),
  /** Default place for the daily Panchang. */
  place: StoredPlaceSchema.nullable(),
  lunarMonthSystem: z.enum(['amanta', 'purnimanta']),
  riseSet: z.enum(['upper-limb-refracted', 'center-unrefracted']),
  nodeType: z.enum(['mean', 'true']),
  timeFormat: z.enum(['12h', '24h']),
  theme: z.enum(['system', 'light', 'dark']),
  /** Notifications that would fire inside this local window are skipped. */
  quietHours: z.looseObject({ start: TimeOfDaySchema, end: TimeOfDaySchema }).nullable(),
  /** Kundli drawing style. Added after version 1 shipped, so it has a default. */
  chartStyle: z.enum(['north', 'south']).default('north'),
  /**
   * The version of the AI companion's data notice the person accepted (null:
   * not yet). Sending questions to a third-party AI model needs this consent;
   * a later notice version asks again.
   */
  companionConsent: z.number().int().min(1).nullable().default(null),
});
export type Preferences = z.infer<typeof PreferencesSchema>;

export const NOTIFIABLE_PERIODS = [
  'rahu-kaal',
  'yamaganda',
  'gulika-kaal',
  'abhijit-muhurta',
  'brahma-muhurta',
  'vijaya-muhurta',
  'nishita-muhurta',
  'dur-muhurtam',
] as const satisfies readonly PeriodKey[];

/** 0 = Sunday … 6 = Saturday. */
export const WEEKDAY_NUMBERS = [0, 1, 2, 3, 4, 5, 6] as const;
export const WEEKDAYS_MON_FRI: readonly number[] = [1, 2, 3, 4, 5];

const WeekdaysSchema = z
  .array(z.number().int().min(0).max(6))
  .min(1)
  .max(7)
  .refine((d) => new Set(d).size === d.length, 'Weekdays must not repeat');

/**
 * Fields every reminder rule has. The optional ones were added after
 * version 1 shipped; a stored rule without them behaves as before.
 */
const RuleBase = {
  id: z.string().min(1).max(64),
  enabled: z.boolean(),
  /**
   * Days of the week on which the reminder may fire (0 = Sunday … 6 =
   * Saturday), judged by the civil date in the rule's place. Absent: every day.
   */
  weekdays: WeekdaysSchema.optional(),
  /**
   * A fixed place for this rule, e.g. the home city while travelling. Absent:
   * the default place in preferences, which follows the place being viewed.
   */
  place: StoredPlaceSchema.optional(),
  /** Fire even inside quiet hours (e.g. Brahma Muhurta for early risers). */
  ignoreQuietHours: z.boolean().optional(),
};

export const NotificationRuleSchema = z.discriminatedUnion('kind', [
  z.looseObject({
    ...RuleBase,
    kind: z.literal('period'),
    period: z.enum(NOTIFIABLE_PERIODS),
    minutesBefore: z.number().int().min(0).max(180),
  }),
  z.looseObject({
    ...RuleBase,
    kind: z.literal('tithi'),
    tithi: z.enum(TITHI_KEYS),
    paksha: z.enum(['shukla', 'krishna', 'any']),
    daysBefore: z.union([z.literal(0), z.literal(1)]),
    at: TimeOfDaySchema,
  }),
  z.looseObject({
    ...RuleBase,
    kind: z.literal('sun'),
    event: z.enum(['sunrise', 'sunset']),
    minutesBefore: z.number().int().min(0).max(180),
  }),
  z.looseObject({
    ...RuleBase,
    kind: z.literal('daily-summary'),
    at: TimeOfDaySchema,
  }),
  /**
   * Sankranti: the Sun's sidereal ingress into a sign (astronomical, from the
   * engine's sign spans). `signs` limits it to some signs (e.g. ['makara']);
   * absent means all twelve. The reminder fires at `at` on the civil date of
   * the ingress, or the day before.
   */
  z.looseObject({
    ...RuleBase,
    kind: z.literal('sankranti'),
    signs: z
      .array(z.enum(RASHI_KEYS))
      .min(1)
      .max(12)
      .refine((d) => new Set(d).size === d.length, 'Signs must not repeat')
      .optional(),
    daysBefore: z.union([z.literal(0), z.literal(1)]),
    at: TimeOfDaySchema,
  }),
]);
export type NotificationRule = z.infer<typeof NotificationRuleSchema>;

/**
 * A Muhurat window the person saved from the planner. The window is copied
 * from the engine result, so it stays readable after the planner criteria or
 * the engine change; `facts` keeps what made it qualify.
 */
export const SavedMuhuratSchema = z
  .looseObject({
    id: z.string().min(1).max(64),
    /** The person's label for the occasion, e.g. "Griha pravesh". */
    title: z.string().trim().min(1).max(80),
    start: z.iso.datetime({ offset: true }),
    end: z.iso.datetime({ offset: true }),
    /** Hindu (sunrise-based) day the window belongs to. */
    date: CivilDateSchema,
    place: StoredPlaceSchema,
    facts: z.looseObject({
      vara: z.enum(VARA_KEYS),
      tithis: z.array(z.enum(TITHI_KEYS)).max(4),
      nakshatras: z.array(z.enum(NAKSHATRA_KEYS)).max(4),
      preferred: z.array(z.enum(PREFERRABLE_PERIODS)).max(PREFERRABLE_PERIODS.length),
      bestScore: z.number().int().min(0).max(10),
    }),
    /** Remind this many minutes before the start; null: no reminder. */
    remindMinutesBefore: z.number().int().min(0).max(10_080).nullable(),
    /** Fire the reminder even inside quiet hours. */
    ignoreQuietHours: z.boolean().optional(),
    savedAt: z.iso.datetime({ offset: true }),
  })
  .refine((m) => Date.parse(m.end) > Date.parse(m.start), { message: 'End must be after start', path: ['end'] });
export type SavedMuhurat = z.infer<typeof SavedMuhuratSchema>;

/** The document format this build writes. Raise it with a migration in storage.ts. */
export const APP_DATA_VERSION = 1 as const;

/**
 * Compatibility of the stored app document across app versions. The web app
 * updates before the mobile apps, a synced copy is written by whichever
 * device saved last, and an export can be imported into an older build.
 *
 * - `schemaVersion` is the format of the build that last wrote the document.
 *   Older documents are upgraded by the migrations in storage.ts.
 * - Every stored object is loose: a field this build does not know is kept
 *   and written back unchanged, so an older build never deletes what a newer
 *   one added. Unknown top-level fields are kept beside the data (see
 *   `parseAppDocument`).
 * - `minReaderVersion` (absent: 1) is the oldest build that may read and
 *   write the document. A newer build raises it when older builds would
 *   misread, reject or damage the document: a field whose meaning changed, a
 *   removed or renamed field, a new value in an existing enum, a new rule
 *   kind, or any relaxed rule (a longer maximum, a wider range or format, a
 *   field that becomes optional or nullable). Adding an optional field, or a
 *   top-level field with a default, does not raise it.
 * - A build opens a document only when `minReaderVersion <= APP_DATA_VERSION`.
 *   Otherwise the document is "too new": the app says so, asks for an update
 *   and never overwrites it. A document with a higher `schemaVersion` that
 *   fails this build's validation is also treated as too new, in case its
 *   writer forgot to raise `minReaderVersion`.
 * - A build that writes a document from a newer build keeps its
 *   `schemaVersion` and `minReaderVersion`.
 */
export const AppDataSchema = z
  .object({
    schemaVersion: z.number().int().min(1),
    minReaderVersion: z.number().int().min(1).optional(),
    profiles: z.array(ProfileSchema).max(50),
    activeProfileId: z.string().nullable(),
    preferences: PreferencesSchema,
    notificationRules: z.array(NotificationRuleSchema).max(50),
    /** Added after version 1 shipped, so it has a default. */
    savedMuhurats: z.array(SavedMuhuratSchema).max(100).default([]),
  })
  .refine((d) => d.activeProfileId === null || d.profiles.some((p) => p.id === d.activeProfileId), {
    message: 'Active profile must exist',
    path: ['activeProfileId'],
  })
  .refine((d) => (d.minReaderVersion ?? 1) <= d.schemaVersion, {
    message: 'minReaderVersion must not exceed schemaVersion',
    path: ['minReaderVersion'],
  })
  .refine((d) => (d.minReaderVersion ?? 1) <= APP_DATA_VERSION, {
    message: 'Saved by a newer version of Astro Guru',
    path: ['minReaderVersion'],
  });
export type AppData = z.infer<typeof AppDataSchema>;

export function defaultPreferences(): Preferences {
  return {
    language: 'en',
    place: null,
    lunarMonthSystem: 'purnimanta',
    riseSet: 'upper-limb-refracted',
    nodeType: 'mean',
    timeFormat: '12h',
    theme: 'system',
    quietHours: { start: '22:00', end: '06:00' },
    chartStyle: 'north',
    companionConsent: null,
  };
}

export function defaultAppData(): AppData {
  return {
    schemaVersion: APP_DATA_VERSION,
    profiles: [],
    activeProfileId: null,
    preferences: defaultPreferences(),
    notificationRules: [
      { id: 'default-rahu-kaal', kind: 'period', period: 'rahu-kaal', minutesBefore: 10, enabled: false },
      { id: 'default-ekadashi', kind: 'tithi', tithi: 'ekadashi', paksha: 'any', daysBefore: 1, at: '19:00', enabled: false },
      { id: 'default-daily', kind: 'daily-summary', at: '07:00', enabled: false },
    ],
    savedMuhurats: [],
  };
}
