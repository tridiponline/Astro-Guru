import { planRemindersForData, type PlannedNotification, type ReminderPlanSummary } from './notifications';
import type { AppData } from './schemas';

/**
 * Keeps a platform's pending local notifications equal to the reminder plan
 * (audit NOTIF-05, NOTIF-09, ARCH-12). Platform code supplies a small port;
 * this module decides when and what to change:
 *
 * - Runs are serialized, and a run that a newer request has overtaken stops
 *   at its next step, so an older run can never schedule after a newer one
 *   (for example after a rule was switched off or all data was deleted).
 * - The plan is computed before anything is cancelled; a failure while
 *   planning leaves the existing notifications in place and is reported.
 * - When the rendered plan is the same as the one last applied (a theme or
 *   profile change), nothing is cancelled or rescheduled.
 * - Every run reports what happened, with the plan summary, so the app can
 *   show what is scheduled and until when.
 */

export type ReminderPermission = 'granted' | 'denied' | 'undetermined';

export interface ScheduledReminder {
  /** The planned notification's deterministic id. */
  id: string;
  fireAtMs: number;
  title: string;
  body: string;
  /** What a tap should open: the reminder's civil date and zone. */
  date: string;
  timeZone: string;
  kind: PlannedNotification['kind'];
}

export interface ReminderPort {
  permission(): Promise<ReminderPermission>;
  /** Remove every pending notification this app scheduled. */
  cancelAll(): Promise<void>;
  schedule(reminder: ScheduledReminder): Promise<void>;
}

export interface ReminderSyncOptions {
  /** Localized title and body for a planned notification (apps use @astro-guru/i18n). */
  render: (n: PlannedNotification, data: AppData) => { title: string; body: string };
  /** The device's IANA zone when the run starts (quiet hours are judged in it). */
  deviceZone: () => string | undefined;
  now?: () => number;
  /** How far ahead to plan (default 7 days). */
  horizonMs?: number;
  /** Most notifications to keep pending (iOS keeps 64; default 60). */
  maxCount?: number;
  /** End a capped or horizon-limited queue with "open the app" (default true). */
  refreshNotice?: boolean;
}

export type ReminderSyncResult =
  | { status: 'scheduled'; count: number; summary: ReminderPlanSummary }
  | { status: 'unchanged'; count: number; summary: ReminderPlanSummary }
  /** No rule enabled, or nothing has a place: every pending reminder was removed. */
  | { status: 'cleared' }
  /** Notifications are not allowed: pending ones were removed; the plan says what would be scheduled. */
  | { status: 'no-permission'; permission: Exclude<ReminderPermission, 'granted'>; summary: ReminderPlanSummary }
  /** A newer request took over before this one finished. */
  | { status: 'superseded' }
  /** Planning or the platform failed. `stage` says whether existing reminders were touched. */
  | { status: 'failed'; stage: 'plan' | 'cancel' | 'schedule'; error: string };

function hasWork(data: AppData): boolean {
  const rulesNeedingPlace = data.notificationRules.filter((r) => r.enabled);
  const rules = rulesNeedingPlace.some((r) => r.place !== undefined || data.preferences.place !== null);
  const muhurats = data.savedMuhurats.some((m) => m.remindMinutesBefore !== null);
  return rules || muhurats;
}

function errorName(e: unknown): string {
  // Names only: messages could carry document content.
  return e instanceof Error ? e.name : 'Error';
}

export interface ReminderSync {
  /** Bring pending notifications in line with `data`. Later requests overtake earlier ones. */
  request(data: AppData): Promise<ReminderSyncResult>;
  /** Forget the last applied plan, so the next request reschedules even if the plan is unchanged. */
  invalidate(): void;
}

export function createReminderSync(port: ReminderPort, opts: ReminderSyncOptions): ReminderSync {
  const now = opts.now ?? (() => Date.now());
  let generation = 0;
  let chain: Promise<unknown> = Promise.resolve();
  /** Fingerprint of the reminders last scheduled in full; null when unknown. */
  let applied: string | null = null;

  async function run(gen: number, data: AppData): Promise<ReminderSyncResult> {
    const overtaken = () => gen !== generation;
    if (overtaken()) return { status: 'superseded' };

    if (!hasWork(data)) {
      if (applied === '') return { status: 'cleared' };
      try {
        await port.cancelAll();
      } catch (e) {
        applied = null;
        return { status: 'failed', stage: 'cancel', error: errorName(e) };
      }
      applied = '';
      return { status: 'cleared' };
    }

    let reminders: ScheduledReminder[];
    let summary: ReminderPlanSummary;
    try {
      const plan = planRemindersForData(data, {
        now: now(),
        deviceZone: opts.deviceZone(),
        horizonMs: opts.horizonMs,
        maxCount: opts.maxCount ?? 60,
        refreshNotice: opts.refreshNotice ?? true,
      });
      summary = plan.summary;
      reminders = plan.notifications.map((n) => ({ id: n.id, fireAtMs: n.fireAtMs, date: n.date, timeZone: n.timeZone, kind: n.kind, ...opts.render(n, data) }));
    } catch (e) {
      return { status: 'failed', stage: 'plan', error: errorName(e) };
    }
    if (overtaken()) return { status: 'superseded' };

    let permission: ReminderPermission;
    try {
      permission = await port.permission();
    } catch (e) {
      return { status: 'failed', stage: 'plan', error: errorName(e) };
    }
    if (overtaken()) return { status: 'superseded' };
    if (permission !== 'granted') {
      try {
        if (applied !== '') await port.cancelAll();
        applied = '';
      } catch (e) {
        applied = null;
        return { status: 'failed', stage: 'cancel', error: errorName(e) };
      }
      return { status: 'no-permission', permission, summary };
    }

    const fingerprint = JSON.stringify(reminders);
    if (fingerprint === applied) return { status: 'unchanged', count: reminders.length, summary };

    try {
      applied = null;
      await port.cancelAll();
    } catch (e) {
      return { status: 'failed', stage: 'cancel', error: errorName(e) };
    }
    for (const r of reminders) {
      if (overtaken()) return { status: 'superseded' };
      try {
        await port.schedule(r);
      } catch (e) {
        return { status: 'failed', stage: 'schedule', error: errorName(e) };
      }
    }
    applied = fingerprint;
    return { status: 'scheduled', count: reminders.length, summary };
  }

  return {
    request(data) {
      const gen = ++generation;
      const result = chain.then(() => run(gen, data));
      chain = result.catch(() => undefined);
      return result;
    },
    invalidate() {
      applied = null;
    },
  };
}
