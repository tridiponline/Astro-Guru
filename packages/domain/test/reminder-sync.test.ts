import { describe, expect, it } from 'vitest';
import { formatNotification } from '@astro-guru/i18n';
import { createReminderSync, type ReminderPermission, type ReminderPort, type ScheduledReminder } from '../src/reminder-sync';
import { defaultAppData, type AppData, type NotificationRule, type Place } from '../src/schemas';
import type { PlannedNotification } from '../src/notifications';

const BENGALURU: Place = { name: 'Bengaluru', latitude: 12.9716, longitude: 77.5946, timeZone: 'Asia/Kolkata', countryCode: 'IN' };
const NOW = Date.parse('2026-01-12T00:00:00+05:30');
const rahu: NotificationRule = { id: 'rk', kind: 'period', period: 'rahu-kaal', minutesBefore: 15, enabled: true, weekdays: [1, 2, 3, 4, 5] };

function data(rules: NotificationRule[], patch: Partial<AppData['preferences']> = {}): AppData {
  const d = defaultAppData();
  return { ...d, notificationRules: rules, preferences: { ...d.preferences, place: BENGALURU, quietHours: null, ...patch } };
}

/** A fake OS queue. `gate` makes every platform call wait until released, to force overlaps. */
class FakePort implements ReminderPort {
  pending = new Map<string, ScheduledReminder>();
  calls: string[] = [];
  perm: ReminderPermission = 'granted';
  gate: Promise<void> | null = null;
  private async step(name: string) {
    this.calls.push(name);
    if (this.gate) await this.gate;
  }
  async permission() {
    await this.step('permission');
    return this.perm;
  }
  async cancelAll() {
    await this.step('cancelAll');
    this.pending.clear();
  }
  async schedule(r: ScheduledReminder) {
    await this.step('schedule');
    this.pending.set(r.id, r);
  }
}

const render = (n: PlannedNotification, d: AppData) => ({
  title: 'Astro Guru',
  body: formatNotification(n, { locale: d.preferences.language, timeZone: n.timeZone, hour12: d.preferences.timeFormat === '12h' }),
});

function sync(port: ReminderPort, extra: Partial<Parameters<typeof createReminderSync>[1]> = {}) {
  return createReminderSync(port, { render, deviceZone: () => 'Asia/Kolkata', now: () => NOW, ...extra });
}

describe('reminder sync (audit NOTIF-05, NOTIF-09, ARCH-12)', () => {
  it('schedules the Bengaluru weekday Rahu Kaal plan with rendered text', async () => {
    const port = new FakePort();
    const r = await sync(port).request(data([rahu]));
    expect(r.status).toBe('scheduled');
    const list = [...port.pending.values()];
    expect(list.length).toBeGreaterThan(0);
    const periods = list.filter((n) => n.kind === 'period');
    // 5 weekdays in the 7-day horizon, then the "open the app" notice.
    expect(periods).toHaveLength(5);
    expect(list.filter((n) => n.kind !== 'period').map((n) => n.kind)).toEqual(['refresh']);
    expect(periods.every((n) => n.body.includes('Rahu Kaal') && n.timeZone === 'Asia/Kolkata')).toBe(true);
    // Weekdays only: no reminder on Saturday 17 or Sunday 18 January 2026.
    expect(periods.map((n) => n.date)).toEqual(['2026-01-12', '2026-01-13', '2026-01-14', '2026-01-15', '2026-01-16']);
    expect(r.status === 'scheduled' && r.summary.next?.id).toBe(list.sort((a, b) => a.fireAtMs - b.fireAtMs)[0]!.id);
  });

  it('a later request wins even when an earlier run is still scheduling', async () => {
    const port = new FakePort();
    let release!: () => void;
    port.gate = new Promise((r) => (release = r));
    const s = sync(port);
    const first = s.request(data([rahu]));
    const second = s.request(data([{ ...rahu, enabled: false }])); // switched off meanwhile
    release();
    port.gate = null;
    expect((await first).status).toBe('superseded');
    expect((await second).status).toBe('cleared');
    expect(port.pending.size).toBe(0);
  });

  it('an earlier run overtaken mid-way stops scheduling, and its call in flight cannot land after the newer run', async () => {
    const port = new FakePort();
    let resolveGate!: () => void;
    const slow: ReminderPort = {
      permission: () => port.permission(),
      cancelAll: () => port.cancelAll(),
      async schedule(r) {
        // The third OS call is slow: it completes only after the newer request has been made.
        if (port.pending.size === 2) await new Promise<void>((res) => (resolveGate = res));
        await port.schedule(r);
      },
    };
    const s2 = createReminderSync(slow, { render, deviceZone: () => 'Asia/Kolkata', now: () => NOW });
    const first = s2.request(data([rahu]));
    await new Promise((r) => setTimeout(r, 20));
    const second = s2.request(data([]));
    resolveGate();
    expect((await first).status).toBe('superseded');
    expect((await second).status).toBe('cleared');
    expect(port.pending.size).toBe(0);
  });

  it('plans before cancelling: a planning failure keeps the current reminders', async () => {
    const port = new FakePort();
    const s = sync(port);
    await s.request(data([rahu]));
    const before = port.pending.size;
    const failing = createReminderSync(port, {
      render: () => {
        throw new TypeError('boom');
      },
      deviceZone: () => 'Asia/Kolkata',
      now: () => NOW,
    });
    expect(await failing.request(data([rahu], { language: 'hi' }))).toEqual({ status: 'failed', stage: 'plan', error: 'TypeError' });
    expect(port.pending.size).toBe(before);
  });

  it('does nothing when an unrelated change leaves the plan as it was', async () => {
    const port = new FakePort();
    const s = sync(port);
    await s.request(data([rahu]));
    port.calls = [];
    const r = await s.request(data([rahu], { theme: 'dark', chartStyle: 'south' }));
    expect(r.status).toBe('unchanged');
    expect(port.calls).toEqual(['permission']);
    // A change that alters the text (language) does reschedule.
    expect((await s.request(data([rahu], { language: 'hi' }))).status).toBe('scheduled');
    expect([...port.pending.values()][0]!.body).toContain('राहु');
  });

  it('without permission, removes pending reminders and still reports the plan', async () => {
    const port = new FakePort();
    const s = sync(port);
    await s.request(data([rahu]));
    port.perm = 'denied';
    const r = await s.request(data([rahu]));
    expect(r.status).toBe('no-permission');
    expect(r.status === 'no-permission' && r.summary.count).toBeGreaterThan(0);
    expect(port.pending.size).toBe(0);
  });

  it('reports a platform failure instead of swallowing it', async () => {
    const port = new FakePort();
    port.schedule = async () => {
      throw new RangeError('quota');
    };
    expect(await sync(port).request(data([rahu]))).toEqual({ status: 'failed', stage: 'schedule', error: 'RangeError' });
  });
});
