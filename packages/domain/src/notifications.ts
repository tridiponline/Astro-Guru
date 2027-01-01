import { DateTime } from 'luxon';
import {
  addDays,
  computePanchang,
  localDateOf,
  localToUtcMs,
  riseSetOnLocalDay,
  toLocalIso,
  type Panchang,
  type RashiKey,
  type TithiSpan,
} from '@astro-guru/astrology-engine';
import type { AppData, NotificationRule, Place, Preferences, SavedMuhurat } from './schemas';

/**
 * Turns notification rules into concrete, timezone-correct local
 * notifications for a run of computed Panchang days. Pure: the apps hand the
 * result to the OS scheduler (expo-notifications on mobile; in-app reminders
 * on web) and re-plan whenever rules, place or date change.
 *
 * Observance days follow the udaya-tithi rule: a tithi is observed on the
 * civil day at whose sunrise it prevails, or — if it begins and ends between
 * two sunrises (kshaya) — on the day it occurs. When a tithi prevails at two
 * consecutive sunrises (vriddhi), reminders use the first of the two days and
 * say only that the tithi prevails at that sunrise. Traditions differ on which
 * day to keep a vrat such as Ekadashi; the UI says so.
 *
 * Message bodies name absolute times ("Rahu Kaal begins at 13:30"), never
 * "in 10 minutes", so a reminder the OS delivers late is still correct.
 */

export type PlannedKind = NotificationRule['kind'] | 'muhurat' | 'refresh';

export interface PlannedNotification {
  /** Deterministic: the same rule and event always produce the same id. */
  id: string;
  /** The rule, or `muhurat:<saved id>`, or `refresh`. */
  ruleId: string;
  kind: PlannedKind;
  /** When to show the notification (ISO local, in the event's place zone). */
  fireAt: string;
  fireAtMs: number;
  /** i18n message key and parameters (ISO instants are formatted by @astro-guru/i18n). */
  messageKey: string;
  params: Record<string, string | number>;
  /** The event the notification refers to (ISO local), if any. */
  eventAt?: string;
  /** Zone the times in the message are shown in: the event's place. */
  timeZone: string;
  /** Civil date (in `timeZone`) the reminder is about; lets a tap open that day. */
  date: string;
}

export interface PlanInput {
  rules: NotificationRule[];
  /** Consecutive Panchang days for the default place (rules without their own place). */
  days: Panchang[];
  /** Name of the default place, shown when a reminder's place needs saying. */
  placeName?: string;
  /** Panchang days for rules with their own place, keyed by `placeKey(place)`. */
  placeDays?: Record<string, Panchang[]>;
  /** Saved Muhurat windows with a reminder set. */
  savedMuhurats?: SavedMuhurat[];
  now: number;
  /** Only plan notifications firing before now + horizon (default 7 days). */
  horizonMs?: number;
  quietHours?: Preferences['quietHours'];
  /**
   * The device's IANA zone. Quiet hours are judged in it, because they protect
   * the person's sleep wherever they are. Default: each event's place zone.
   */
  deviceZone?: string;
  /** iOS keeps at most 64 pending local notifications; default 60. */
  maxCount?: number;
  /**
   * Add one final notice, shortly before the planned reminders run out, asking
   * the person to open the app so the next ones can be planned (mobile, where
   * reminders are scheduled ahead with the OS). Takes one of the maxCount slots.
   */
  refreshNotice?: boolean;
}

export interface ReminderPlanSummary {
  /** Reminders planned, not counting the refresh notice. */
  count: number;
  /** The first planned reminder, if any. */
  next: PlannedNotification | null;
  /**
   * Reminders are complete up to this instant: the horizon, or the last planned
   * reminder when the count cap cut the plan short. Null when nothing is planned.
   */
  coveredUntilMs: number | null;
  /** The count cap dropped some reminders inside the horizon. */
  capped: boolean;
  /** Per rule id: reminders inside the horizon that quiet hours suppressed. */
  skippedQuietHours: Record<string, number>;
  /** Enabled rules that could not be planned because no place is set. */
  unplacedRules: string[];
}

export interface ReminderPlan {
  notifications: PlannedNotification[];
  summary: ReminderPlanSummary;
}

const MINUTE = 60_000;
const DAY = 86_400_000;

/** Stable key for a place's coordinates and zone (used to share Panchang days between rules). */
export function placeKey(place: Pick<Place, 'latitude' | 'longitude' | 'timeZone'>): string {
  return `${place.latitude.toFixed(4)},${place.longitude.toFixed(4)},${place.timeZone}`;
}

function minutesOfDay(iso: string): number {
  const dt = DateTime.fromISO(iso, { setZone: true });
  return dt.hour * 60 + dt.minute;
}

function parseHHMM(s: string): number {
  const [h, m] = s.split(':').map(Number);
  return h! * 60 + m!;
}

/** True if a local time falls inside quiet hours (window may wrap midnight). */
export function inQuietHours(iso: string, quiet: Preferences['quietHours']): boolean {
  if (!quiet) return false;
  const t = minutesOfDay(iso);
  const start = parseHHMM(quiet.start);
  const end = parseHHMM(quiet.end);
  if (start === end) return false;
  return start < end ? t >= start && t < end : t >= start || t < end;
}

/** True if a wall-clock time ("HH:MM") a rule fires at lies inside quiet hours. */
export function clockTimeInQuietHours(at: string, quiet: Preferences['quietHours']): boolean {
  return inQuietHours(`2000-01-01T${at}:00Z`, quiet);
}

/** The first instant at or after `ms` outside quiet hours, judged in `zone`. */
export function afterQuietHours(ms: number, quiet: Preferences['quietHours'], zone: string): number {
  if (!quiet || !inQuietHours(toLocalIso(ms, zone), quiet)) return ms;
  const [h, m] = quiet.end.split(':').map(Number);
  let end = DateTime.fromMillis(ms, { zone }).set({ hour: h!, minute: m!, second: 0, millisecond: 0 });
  if (end.toMillis() <= ms) end = end.plus({ days: 1 });
  return end.toMillis();
}

/** Tithis observed on a Panchang day (udaya tithi plus any kshaya tithi). */
export function observedTithis(day: Panchang): TithiSpan[] {
  if (!day.sun.sunrise || !day.sun.nextSunrise) return day.tithi.slice(0, 1);
  const rise = Date.parse(day.sun.sunrise);
  const next = Date.parse(day.sun.nextSunrise);
  return day.tithi.filter((t) => {
    const s = Date.parse(t.start);
    const e = Date.parse(t.end);
    const atSunrise = s <= rise && e > rise;
    const kshaya = s > rise && e < next;
    return atSunrise || kshaya;
  });
}

/** Sunrise of the civil day before `day`, from the neighbouring day if given, else computed. */
function previousSunriseMs(day: Panchang, previous: Panchang | undefined): number | null {
  const prevDate = addDays(day.date, -1);
  if (previous && previous.date === prevDate && previous.timeZone === day.timeZone) {
    return previous.sun.sunrise ? Date.parse(previous.sun.sunrise) : null;
  }
  return riseSetOnLocalDay('sun', prevDate, day.timeZone, day.location, day.method.riseSet).rise;
}

/**
 * True when `t` already prevailed at the previous civil day's sunrise, i.e.
 * `day` is the second day of a vriddhi tithi and the first one carries it.
 */
export function isSecondVriddhiDay(t: TithiSpan, day: Panchang, previous?: Panchang): boolean {
  if (!day.sun.sunrise) return false;
  const rise = Date.parse(day.sun.sunrise);
  const s = Date.parse(t.start);
  if (s > rise) return false; // kshaya, or begins after this sunrise
  const prevRise = previousSunriseMs(day, previous);
  return prevRise !== null && s <= prevRise && Date.parse(t.end) > prevRise;
}

/** Sankrantis (sidereal solar ingresses) that happen within a Panchang day's window. */
export function sankrantisIn(day: Panchang): Array<{ sign: RashiKey; at: string }> {
  return day.sunSign.slice(1).map((s) => ({ sign: s.key, at: s.start }));
}

function weekdayOf(ms: number, zone: string): number {
  return DateTime.fromMillis(ms, { zone }).weekday % 7; // luxon: Monday 1 … Sunday 7
}

export function planReminders(input: PlanInput): ReminderPlan {
  const horizon = input.now + (input.horizonMs ?? 7 * DAY);
  const quiet = input.quietHours ?? null;
  const candidates = new Map<string, PlannedNotification>();
  const skippedQuietHours: Record<string, number> = {};
  const unplacedRules: string[] = [];

  const add = (
    n: Omit<PlannedNotification, 'fireAt' | 'date'> & { date?: string },
    opts: { ignoreQuietHours?: boolean; weekdays?: readonly number[] },
  ) => {
    if (n.fireAtMs <= input.now || n.fireAtMs > horizon) return;
    if (opts.weekdays && !opts.weekdays.includes(weekdayOf(n.fireAtMs, n.timeZone))) return;
    const quietZone = input.deviceZone ?? n.timeZone;
    if (!opts.ignoreQuietHours && inQuietHours(toLocalIso(n.fireAtMs, quietZone), quiet)) {
      skippedQuietHours[n.ruleId] = (skippedQuietHours[n.ruleId] ?? 0) + 1;
      return;
    }
    candidates.set(n.id, {
      ...n,
      fireAt: toLocalIso(n.fireAtMs, n.timeZone),
      date: n.date ?? localDateOf(n.eventAt ? Date.parse(n.eventAt) : n.fireAtMs, n.timeZone),
    });
  };

  for (const rule of input.rules) {
    if (!rule.enabled) continue;
    const days = rule.place ? (input.placeDays?.[placeKey(rule.place)] ?? []) : input.days;
    if (!days.length) {
      if (!rule.place && !input.days.length) unplacedRules.push(rule.id);
      continue;
    }
    const placeName = rule.place?.name ?? input.placeName;
    const opts = { ignoreQuietHours: rule.ignoreQuietHours, weekdays: rule.weekdays };
    // Say the place when the rule has its own, or when the device is elsewhere.
    const withPlace = (tz: string, params: Record<string, string | number>) =>
      placeName && (rule.place || (input.deviceZone && input.deviceZone !== tz)) ? { ...params, place: placeName } : params;

    days.forEach((day, i) => {
      const tz = day.timeZone;
      switch (rule.kind) {
        case 'period': {
          for (const p of day.periods) {
            if (p.key !== rule.period) continue;
            if (p.note === 'not-observed-on-wednesday') continue;
            add(
              {
                id: `${rule.id}:${p.start}`,
                ruleId: rule.id,
                kind: rule.kind,
                fireAtMs: Date.parse(p.start) - rule.minutesBefore * MINUTE,
                messageKey: rule.minutesBefore > 0 ? 'notify.period.soon' : 'notify.period.now',
                params: withPlace(tz, { period: p.key, minutes: rule.minutesBefore, start: p.start, end: p.end }),
                eventAt: p.start,
                timeZone: tz,
              },
              opts,
            );
          }
          break;
        }
        case 'tithi': {
          for (const t of observedTithis(day)) {
            if (t.key !== rule.tithi) continue;
            if (rule.paksha !== 'any' && t.paksha !== rule.paksha) continue;
            if (isSecondVriddhiDay(t, day, days[i - 1])) continue;
            const fireDate = addDays(day.date, -rule.daysBefore);
            add(
              {
                id: `${rule.id}:${day.date}:${t.number}`,
                ruleId: rule.id,
                kind: rule.kind,
                fireAtMs: localToUtcMs(fireDate, rule.at, tz),
                messageKey: rule.daysBefore === 1 ? 'notify.tithi.tomorrow' : 'notify.tithi.today',
                params: withPlace(tz, { tithi: t.key, paksha: t.paksha, date: day.date, start: t.start, end: t.end }),
                eventAt: t.start,
                timeZone: tz,
                date: day.date,
              },
              opts,
            );
          }
          break;
        }
        case 'sun': {
          const at = rule.event === 'sunrise' ? day.sun.sunrise : day.sun.sunset;
          if (!at) break;
          add(
            {
              id: `${rule.id}:${day.date}`,
              ruleId: rule.id,
              kind: rule.kind,
              fireAtMs: Date.parse(at) - rule.minutesBefore * MINUTE,
              messageKey: `notify.sun.${rule.event}`,
              params: withPlace(tz, { minutes: rule.minutesBefore, time: at }),
              eventAt: at,
              timeZone: tz,
              date: day.date,
            },
            opts,
          );
          break;
        }
        case 'daily-summary': {
          const rahu = day.periods.find((p) => p.key === 'rahu-kaal');
          const full = day.sun.sunrise && day.sun.sunset && rahu;
          add(
            {
              id: `${rule.id}:${day.date}`,
              ruleId: rule.id,
              kind: rule.kind,
              fireAtMs: localToUtcMs(day.date, rule.at, tz),
              messageKey: full ? 'notify.daily' : 'notify.dailyShort',
              params: withPlace(tz, {
                date: day.date,
                tithi: day.tithi[0]?.key ?? '',
                nakshatra: day.nakshatra[0]?.key ?? '',
                ...(full ? { sunrise: day.sun.sunrise!, sunset: day.sun.sunset!, rahuStart: rahu.start, rahuEnd: rahu.end } : {}),
              }),
              timeZone: tz,
              date: day.date,
            },
            opts,
          );
          break;
        }
        case 'sankranti': {
          for (const s of sankrantisIn(day)) {
            if (rule.signs && !rule.signs.includes(s.sign)) continue;
            const civil = localDateOf(Date.parse(s.at), tz);
            add(
              {
                id: `${rule.id}:${s.at}`,
                ruleId: rule.id,
                kind: rule.kind,
                fireAtMs: localToUtcMs(addDays(civil, -rule.daysBefore), rule.at, tz),
                messageKey: rule.daysBefore === 1 ? 'notify.sankranti.tomorrow' : 'notify.sankranti.today',
                params: withPlace(tz, { sign: s.sign, date: civil, time: s.at }),
                eventAt: s.at,
                timeZone: tz,
                date: civil,
              },
              opts,
            );
          }
          break;
        }
      }
    });
  }

  for (const m of input.savedMuhurats ?? []) {
    if (m.remindMinutesBefore === null) continue;
    const tz = m.place.timeZone;
    const civil = localDateOf(Date.parse(m.start), tz);
    add(
      {
        id: `muhurat:${m.id}:${m.start}`,
        ruleId: `muhurat:${m.id}`,
        kind: 'muhurat',
        fireAtMs: Date.parse(m.start) - m.remindMinutesBefore * MINUTE,
        messageKey: 'notify.muhurat',
        params: { title: m.title, date: civil, start: m.start, end: m.end, place: m.place.name },
        eventAt: m.start,
        timeZone: tz,
        date: civil,
      },
      { ignoreQuietHours: m.ignoreQuietHours },
    );
  }

  const sorted = [...candidates.values()].sort((a, b) => a.fireAtMs - b.fireAtMs || a.id.localeCompare(b.id));
  const maxCount = Math.max(1, input.maxCount ?? 60);
  const limit = input.refreshNotice ? maxCount - 1 : maxCount;
  const notifications = sorted.slice(0, limit);
  const capped = sorted.length > notifications.length;
  const last = notifications[notifications.length - 1];
  const coveredUntilMs = notifications.length ? (capped ? last!.fireAtMs : horizon) : null;

  if (input.refreshNotice && coveredUntilMs !== null && last) {
    // Twelve hours before the plan runs out, but after the first reminder and outside quiet hours.
    const zone = input.deviceZone ?? last.timeZone;
    const at = afterQuietHours(Math.max(coveredUntilMs - 12 * 60 * MINUTE, notifications[0]!.fireAtMs + MINUTE), quiet, zone);
    notifications.push({
      id: 'refresh',
      ruleId: 'refresh',
      kind: 'refresh',
      fireAt: toLocalIso(at, zone),
      fireAtMs: at,
      messageKey: 'notify.refresh',
      params: { until: toLocalIso(coveredUntilMs, zone) },
      timeZone: zone,
      date: localDateOf(at, zone),
    });
    notifications.sort((a, b) => a.fireAtMs - b.fireAtMs || a.id.localeCompare(b.id));
  }

  const count = notifications.filter((n) => n.kind !== 'refresh').length;
  return {
    notifications,
    summary: {
      count,
      next: notifications.find((n) => n.kind !== 'refresh') ?? null,
      coveredUntilMs,
      capped,
      skippedQuietHours,
      unplacedRules,
    },
  };
}

/** The planned notifications only (see planReminders for the summary). */
export function planNotifications(input: PlanInput): PlannedNotification[] {
  return planReminders(input).notifications;
}

export interface ReminderOptions {
  now: number;
  /** The device's IANA zone (quiet hours are judged in it). */
  deviceZone?: string;
  /** How far ahead to plan, in ms (default 7 days). */
  horizonMs?: number;
  maxCount?: number;
  refreshNotice?: boolean;
}

/**
 * Plan every reminder in an app document: computes the Panchang days each
 * place needs (the default place and any rule's own place), covering the
 * horizon plus the largest "day before" lead, then plans. The apps call this
 * and only deal with delivery.
 */
export function planRemindersForData(data: AppData, opts: ReminderOptions): ReminderPlan {
  const horizonMs = opts.horizonMs ?? 7 * DAY;
  const prefs = data.preferences;
  const enabled = data.notificationRules.filter((r) => r.enabled);
  const places = new Map<string, { place: Pick<Place, 'latitude' | 'longitude' | 'timeZone'>; lead: number }>();
  const need = (place: Pick<Place, 'latitude' | 'longitude' | 'timeZone'>, lead: number) => {
    const key = placeKey(place);
    const cur = places.get(key);
    places.set(key, { place, lead: Math.max(cur?.lead ?? 0, lead) });
  };
  for (const r of enabled) {
    const place = r.place ?? prefs.place;
    if (place) need(place, r.kind === 'tithi' || r.kind === 'sankranti' ? r.daysBefore : 0);
  }

  const computed = new Map<string, Panchang[]>();
  for (const [key, { place, lead }] of places) {
    const today = localDateOf(opts.now, place.timeZone);
    // The day before today (eve reminders, vriddhi check) through the horizon plus the lead.
    const count = Math.ceil(horizonMs / DAY) + 2 + lead;
    computed.set(
      key,
      Array.from({ length: count }, (_, i) =>
        computePanchang({
          date: addDays(today, i - 1),
          location: { latitude: place.latitude, longitude: place.longitude },
          timeZone: place.timeZone,
          options: { riseSet: prefs.riseSet },
        }),
      ),
    );
  }

  return planReminders({
    rules: enabled,
    days: prefs.place ? (computed.get(placeKey(prefs.place)) ?? []) : [],
    placeName: prefs.place?.name,
    placeDays: Object.fromEntries(computed),
    savedMuhurats: data.savedMuhurats,
    now: opts.now,
    horizonMs,
    quietHours: prefs.quietHours,
    deviceZone: opts.deviceZone,
    maxCount: opts.maxCount,
    refreshNotice: opts.refreshNotice,
  });
}
