import { DateTime } from 'luxon';
import { localToUtcMs, toLocalIso, addDays, type Panchang, type TithiSpan } from '@astro-guru/astrology-engine';
import type { NotificationRule, Preferences } from './schemas';

/**
 * Turns notification rules into concrete, timezone-correct local
 * notifications for a run of computed Panchang days. Pure: the apps hand the
 * result to the OS scheduler (expo-notifications on mobile; in-app reminders
 * on web) and re-plan whenever rules, place or date change.
 *
 * Observance days follow the udaya-tithi rule: a tithi is observed on the
 * civil day at whose sunrise it prevails, or — if it begins and ends between
 * two sunrises (kshaya) — on the day it occurs. Traditions differ for vrats
 * such as Ekadashi; the UI says so.
 */

export interface PlannedNotification {
  /** Deterministic: the same rule and event always produce the same id. */
  id: string;
  ruleId: string;
  kind: NotificationRule['kind'];
  /** When to show the notification (ISO local). */
  fireAt: string;
  fireAtMs: number;
  /** i18n message key and parameters. */
  messageKey: string;
  params: Record<string, string | number>;
  /** The event the notification refers to (ISO local), if any. */
  eventAt?: string;
}

export interface PlanInput {
  rules: NotificationRule[];
  /** Consecutive Panchang days, all for the same place/zone. */
  days: Panchang[];
  now: number;
  /** Only plan notifications firing before now + horizon (default 7 days). */
  horizonMs?: number;
  quietHours?: Preferences['quietHours'];
  /** iOS keeps at most 64 pending local notifications; default 60. */
  maxCount?: number;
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

export function planNotifications(input: PlanInput): PlannedNotification[] {
  const horizon = input.now + (input.horizonMs ?? 7 * 86_400_000);
  const out = new Map<string, PlannedNotification>();
  const add = (n: Omit<PlannedNotification, 'fireAtMs'> & { fireAtMs?: number }) => {
    const fireAtMs = n.fireAtMs ?? Date.parse(n.fireAt);
    if (fireAtMs <= input.now || fireAtMs > horizon) return;
    if (inQuietHours(n.fireAt, input.quietHours ?? null)) return;
    out.set(n.id, { ...n, fireAtMs });
  };

  for (const rule of input.rules) {
    if (!rule.enabled) continue;
    for (const day of input.days) {
      const tz = day.timeZone;
      switch (rule.kind) {
        case 'period': {
          for (const p of day.periods) {
            if (p.key !== rule.period) continue;
            if (p.note === 'not-observed-on-wednesday') continue;
            const fireAtMs = Date.parse(p.start) - rule.minutesBefore * 60_000;
            add({
              id: `${rule.id}:${p.start}`,
              ruleId: rule.id,
              kind: rule.kind,
              fireAt: toLocalIso(fireAtMs, tz),
              fireAtMs,
              messageKey: rule.minutesBefore > 0 ? 'notify.period.soon' : 'notify.period.now',
              params: { period: p.key, minutes: rule.minutesBefore, start: p.start, end: p.end },
              eventAt: p.start,
            });
          }
          break;
        }
        case 'tithi': {
          for (const t of observedTithis(day)) {
            if (t.key !== rule.tithi) continue;
            if (rule.paksha !== 'any' && t.paksha !== rule.paksha) continue;
            const fireDate = addDays(day.date, -rule.daysBefore);
            const fireAtMs = localToUtcMs(fireDate, rule.at, tz);
            add({
              id: `${rule.id}:${day.date}:${t.number}`,
              ruleId: rule.id,
              kind: rule.kind,
              fireAt: toLocalIso(fireAtMs, tz),
              fireAtMs,
              messageKey: rule.daysBefore === 1 ? 'notify.tithi.tomorrow' : 'notify.tithi.today',
              params: { tithi: t.key, paksha: t.paksha, date: day.date, start: t.start, end: t.end },
              eventAt: t.start,
            });
          }
          break;
        }
        case 'sun': {
          const at = rule.event === 'sunrise' ? day.sun.sunrise : day.sun.sunset;
          if (!at) break;
          const fireAtMs = Date.parse(at) - rule.minutesBefore * 60_000;
          add({
            id: `${rule.id}:${day.date}`,
            ruleId: rule.id,
            kind: rule.kind,
            fireAt: toLocalIso(fireAtMs, tz),
            fireAtMs,
            messageKey: `notify.sun.${rule.event}`,
            params: { minutes: rule.minutesBefore, time: at },
            eventAt: at,
          });
          break;
        }
        case 'daily-summary': {
          const fireAtMs = localToUtcMs(day.date, rule.at, tz);
          add({
            id: `${rule.id}:${day.date}`,
            ruleId: rule.id,
            kind: rule.kind,
            fireAt: toLocalIso(fireAtMs, tz),
            fireAtMs,
            messageKey: 'notify.daily',
            params: {
              date: day.date,
              tithi: day.tithi[0]?.key ?? '',
              nakshatra: day.nakshatra[0]?.key ?? '',
            },
          });
          break;
        }
      }
    }
  }

  return [...out.values()].sort((a, b) => a.fireAtMs - b.fireAtMs).slice(0, input.maxCount ?? 60);
}
