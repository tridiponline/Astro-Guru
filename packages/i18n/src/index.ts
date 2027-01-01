import i18next, { type i18n } from 'i18next';
import { en, type Messages } from './locales/en';
import { hi } from './locales/hi';

export { en, hi };
export type { Messages };

export const LOCALES = { en, hi } as const;
export type Locale = keyof typeof LOCALES;
export const SUPPORTED_LOCALES = Object.keys(LOCALES) as Locale[];
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', hi: 'हिन्दी' };
/** BCP-47 tags used for Intl formatting. */
export const INTL_TAGS: Record<Locale, string> = { en: 'en-IN', hi: 'hi-IN' };

export function isLocale(x: string): x is Locale {
  return x in LOCALES;
}

/** A fresh, synchronously initialised i18next instance (one per app/request). */
export function createI18n(locale: Locale = 'en'): i18n {
  const instance = i18next.createInstance();
  void instance.init({
    resources: { en: { translation: en }, hi: { translation: hi } },
    lng: locale,
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    initAsync: false,
    returnNull: false,
  });
  return instance;
}

/** Look up a dotted key ("tithi.ekadashi") without i18next; falls back to English, then the key. */
export function lookup(locale: Locale, key: string): string {
  const get = (root: unknown): string | undefined => {
    let node: unknown = root;
    for (const part of key.split('.')) {
      if (typeof node !== 'object' || node === null) return undefined;
      node = (node as Record<string, unknown>)[part];
    }
    return typeof node === 'string' ? node : undefined;
  };
  return get(LOCALES[locale]) ?? get(en) ?? key;
}

/** Replace {{name}} placeholders. */
export function interpolate(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (k in params ? String(params[k]) : `{{${k}}}`));
}

export interface TimeFormatOptions {
  locale: Locale;
  /** Zone to display in — the place's zone, not the device's. */
  timeZone: string;
  hour12: boolean;
}

/** "07:14" / "7:14 am" for an ISO instant, shown in the place's time zone. */
export function formatTime(iso: string, opts: TimeFormatOptions): string {
  return new Intl.DateTimeFormat(INTL_TAGS[opts.locale], {
    hour: 'numeric',
    minute: '2-digit',
    hour12: opts.hour12,
    timeZone: opts.timeZone,
  }).format(new Date(iso));
}

/** A wall-clock time ("HH:MM") with no instant or zone, e.g. a birth time: "6:30 am" / "06:30". */
export function formatClockTime(hhmm: string, locale: Locale, hour12: boolean): string {
  return new Intl.DateTimeFormat(INTL_TAGS[locale], { hour: 'numeric', minute: '2-digit', hour12, timeZone: 'UTC' }).format(
    new Date(`2000-01-01T${hhmm.slice(0, 5)}:00Z`),
  );
}

/** Long civil date, e.g. "Thursday, 15 January 2026", for a YYYY-MM-DD string. */
export function formatCivilDate(date: string, locale: Locale, style: 'long' | 'medium' = 'long'): string {
  const d = new Date(`${date}T12:00:00Z`);
  return new Intl.DateTimeFormat(INTL_TAGS[locale], {
    weekday: style === 'long' ? 'long' : 'short',
    day: 'numeric',
    month: style === 'long' ? 'long' : 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

/** Civil date of an instant in a zone, for "(next day)" markers. */
export function civilDateInZone(iso: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso));
  const v = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${v('year')}-${v('month')}-${v('day')}`;
}

function dayMarker(iso: string, timeZone: string, referenceDate: string, locale: Locale): string {
  const d = civilDateInZone(iso, timeZone);
  if (d > referenceDate) return lookup(locale, 'common.nextDay');
  if (d < referenceDate) return lookup(locale, 'common.previousDay');
  return '';
}

/** A time on a Panchang day, marked "(next day)" / "(previous day)" when it falls on another civil date. */
export function formatTimeOnDay(iso: string, referenceDate: string, opts: TimeFormatOptions): string {
  const text = formatTime(iso, opts);
  const marker = dayMarker(iso, opts.timeZone, referenceDate, opts.locale);
  return marker ? `${text} ${marker}` : text;
}

export interface RangeParts {
  start: string;
  end: string;
  /** Marker for the start alone ("(previous day)"), or ''. */
  startMarker: string;
  /** Marker for the end alone ("(next day)"), or ''. */
  endMarker: string;
  /** Marker for the whole range when both ends fall on the same other day, or ''. */
  sharedMarker: string;
}

/**
 * The parts of a start–end span on a Panchang day, so a UI can keep each time
 * and its marker together. Markers follow formatRangeOnDay: when both ends
 * fall on the same other day only `sharedMarker` is set.
 */
export function formatRangePartsOnDay(startIso: string, endIso: string, referenceDate: string, opts: TimeFormatOptions): RangeParts {
  const start = formatTime(startIso, opts);
  const end = formatTime(endIso, opts);
  const ms = dayMarker(startIso, opts.timeZone, referenceDate, opts.locale);
  const me = dayMarker(endIso, opts.timeZone, referenceDate, opts.locale);
  if (ms && ms === me) return { start, end, startMarker: '', endMarker: '', sharedMarker: me };
  return { start, end, startMarker: ms, endMarker: me, sharedMarker: '' };
}

/**
 * A start–end span on a Panchang day. The day marker is attached once: to
 * the end when only the end crosses midnight, after the whole range when
 * both ends fall on the same other day.
 */
export function formatRangeOnDay(startIso: string, endIso: string, referenceDate: string, opts: TimeFormatOptions): string {
  const p = formatRangePartsOnDay(startIso, endIso, referenceDate, opts);
  const range = (start: string, end: string) => interpolate(lookup(opts.locale, 'common.range'), { start, end });
  if (p.sharedMarker) return `${range(p.start, p.end)} ${p.sharedMarker}`;
  return range(p.startMarker ? `${p.start} ${p.startMarker}` : p.start, p.endMarker ? `${p.end} ${p.endMarker}` : p.end);
}

/** A whole number of minutes as "1 h 19 min" / "45 min" in the locale. */
export function formatDuration(minutes: number, locale: Locale): string {
  const m = Math.max(0, Math.round(minutes));
  const hours = Math.floor(m / 60);
  if (hours === 0) return interpolate(lookup(locale, 'muhurat.durationMinutes'), { minutes: m });
  return m % 60 === 0
    ? interpolate(lookup(locale, 'muhurat.durationHours'), { hours })
    : interpolate(lookup(locale, 'muhurat.duration'), { hours, minutes: m % 60 });
}

export interface NotificationLike {
  messageKey: string;
  params: Record<string, string | number>;
  /** Zone the event's times are shown in (the event's place); overrides opts.timeZone. */
  timeZone?: string;
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const CIVIL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PARAMS = ['start', 'end', 'time', 'sunrise', 'sunset', 'rahuStart', 'rahuEnd'] as const;

/**
 * Render a planned notification (from @astro-guru/domain) as text. Times are
 * shown in the event's zone; when the notification names a civil `date`,
 * times on other dates get a "(next day)" / "(previous day)" marker. A
 * `place` parameter adds "(<place> time)".
 */
export function formatNotification(n: NotificationLike, opts: TimeFormatOptions): string {
  const o = { ...opts, timeZone: n.timeZone ?? opts.timeZone };
  const p = n.params;
  const ref = typeof p.date === 'string' && CIVIL_DATE.test(p.date) ? p.date : null;
  const time = (v: string | number | undefined) =>
    typeof v === 'string' && ISO_INSTANT.test(v) ? (ref ? formatTimeOnDay(v, ref, o) : formatTime(v, o)) : String(v ?? '');
  const params: Record<string, string | number> = { ...p };
  if (typeof p.period === 'string') params.period = lookup(o.locale, `period.${p.period}`);
  if (typeof p.tithi === 'string') params.tithi = lookup(o.locale, `tithi.${p.tithi}`);
  if (typeof p.paksha === 'string') params.paksha = lookup(o.locale, `paksha.${p.paksha}`);
  if (typeof p.nakshatra === 'string') params.nakshatra = lookup(o.locale, `nakshatra.${p.nakshatra}`);
  if (typeof p.sign === 'string') params.sign = lookup(o.locale, `rashi.${p.sign}`);
  for (const k of TIME_PARAMS) if (k in p) params[k] = time(p[k]);
  if (ref) params.date = formatCivilDate(ref, o.locale, 'medium');
  if (typeof p.until === 'string' && ISO_INSTANT.test(p.until)) {
    params.until = `${formatCivilDate(civilDateInZone(p.until, o.timeZone), o.locale, 'medium')}, ${formatTime(p.until, o)}`;
  }
  const text = interpolate(lookup(o.locale, n.messageKey), params);
  return typeof p.place === 'string' && p.place ? interpolate(lookup(o.locale, 'notify.withPlace'), { text, place: p.place }) : text;
}
