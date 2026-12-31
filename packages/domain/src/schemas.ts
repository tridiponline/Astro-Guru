import { z } from 'zod';
import { IANAZone, DateTime } from 'luxon';
import { TITHI_KEYS, type PeriodKey } from '@astro-guru/astrology-engine';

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

export const BirthDetailsSchema = z
  .object({
    date: CivilDateSchema.refine((d) => d >= '1800-01-01' && d <= '2100-12-31', 'Birth dates from 1800 to 2100 are supported'),
    /** Local clock time at the birth place; null when unknown. */
    time: z.string().regex(HHMM_OPT_SS, 'Expected HH:MM or HH:MM:SS').nullable(),
    timeAccuracy: z.enum(['exact', 'approximate', 'unknown']),
    place: PlaceSchema,
  })
  .refine((b) => (b.time === null) === (b.timeAccuracy === 'unknown'), {
    message: 'Time must be empty exactly when accuracy is "unknown"',
    path: ['time'],
  });
export type BirthDetails = z.infer<typeof BirthDetailsSchema>;

export const ProfileSchema = z.object({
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

export const PreferencesSchema = z.object({
  language: z.enum(LANGUAGES),
  /** Default place for the daily Panchang. */
  place: PlaceSchema.nullable(),
  lunarMonthSystem: z.enum(['amanta', 'purnimanta']),
  riseSet: z.enum(['upper-limb-refracted', 'center-unrefracted']),
  nodeType: z.enum(['mean', 'true']),
  timeFormat: z.enum(['12h', '24h']),
  theme: z.enum(['system', 'light', 'dark']),
  /** Notifications that would fire inside this local window are skipped. */
  quietHours: z.object({ start: TimeOfDaySchema, end: TimeOfDaySchema }).nullable(),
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
  'dur-muhurtam',
] as const satisfies readonly PeriodKey[];

const RuleBase = { id: z.string().min(1).max(64), enabled: z.boolean() };

export const NotificationRuleSchema = z.discriminatedUnion('kind', [
  z.object({
    ...RuleBase,
    kind: z.literal('period'),
    period: z.enum(NOTIFIABLE_PERIODS),
    minutesBefore: z.number().int().min(0).max(180),
  }),
  z.object({
    ...RuleBase,
    kind: z.literal('tithi'),
    tithi: z.enum(TITHI_KEYS),
    paksha: z.enum(['shukla', 'krishna', 'any']),
    daysBefore: z.union([z.literal(0), z.literal(1)]),
    at: TimeOfDaySchema,
  }),
  z.object({
    ...RuleBase,
    kind: z.literal('sun'),
    event: z.enum(['sunrise', 'sunset']),
    minutesBefore: z.number().int().min(0).max(180),
  }),
  z.object({
    ...RuleBase,
    kind: z.literal('daily-summary'),
    at: TimeOfDaySchema,
  }),
]);
export type NotificationRule = z.infer<typeof NotificationRuleSchema>;

export const APP_DATA_VERSION = 1 as const;

export const AppDataSchema = z
  .object({
    schemaVersion: z.literal(APP_DATA_VERSION),
    profiles: z.array(ProfileSchema).max(50),
    activeProfileId: z.string().nullable(),
    preferences: PreferencesSchema,
    notificationRules: z.array(NotificationRuleSchema).max(50),
  })
  .refine((d) => d.activeProfileId === null || d.profiles.some((p) => p.id === d.activeProfileId), {
    message: 'Active profile must exist',
    path: ['activeProfileId'],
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
  };
}
