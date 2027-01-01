import { describe, expect, it } from 'vitest';
import { computePanchangRange, localDateOf } from '@astro-guru/astrology-engine';
import { formatNotification } from '@astro-guru/i18n';
import {
  afterQuietHours,
  clockTimeInQuietHours,
  observedTithis,
  placeKey,
  planReminders,
  planRemindersForData,
  WEEKDAYS_MON_FRI,
  type PlannedNotification,
} from '../src';
import { AppDataSchema, defaultAppData, type AppData, type NotificationRule, type Place, type SavedMuhurat } from '../src/schemas';

const BENGALURU: Place = { name: 'Bengaluru', latitude: 12.9716, longitude: 77.5946, timeZone: 'Asia/Kolkata', countryCode: 'IN' };
const DELHI: Place = { name: 'New Delhi', latitude: 28.6139, longitude: 77.209, timeZone: 'Asia/Kolkata', countryCode: 'IN' };
const range = (place: Place, startDate: string, days: number) =>
  computePanchangRange({ startDate, days, location: place, timeZone: place.timeZone });
const en = { locale: 'en' as const, timeZone: 'Asia/Kolkata', hour12: false };
const text = (n: PlannedNotification) => formatNotification(n, en);

function appData(patch: Partial<AppData>): AppData {
  const base = defaultAppData();
  return AppDataSchema.parse({ ...base, ...patch, preferences: { ...base.preferences, ...patch.preferences } });
}

describe('product scenario: 15 min before Rahu Kaal every weekday in Bengaluru', () => {
  // Monday 2026-01-12 00:00 IST; the default (viewed) place is Delhi.
  const now = Date.parse('2026-01-12T00:00:00+05:30');
  const rule: NotificationRule = {
    id: 'rk-blr',
    kind: 'period',
    period: 'rahu-kaal',
    minutesBefore: 15,
    enabled: true,
    weekdays: [...WEEKDAYS_MON_FRI],
    place: BENGALURU,
  };
  const data = appData({ notificationRules: [rule], preferences: { ...defaultAppData().preferences, place: DELHI, quietHours: null } });
  const plan = planRemindersForData(data, { now, deviceZone: 'Asia/Kolkata' });

  it('fires only Monday to Friday, 15 minutes before Bengaluru’s Rahu Kaal', () => {
    const dates = plan.notifications.map((n) => n.fireAt.slice(0, 10));
    expect(dates).toEqual(['2026-01-12', '2026-01-13', '2026-01-14', '2026-01-15', '2026-01-16']);
    const blr = range(BENGALURU, '2026-01-12', 5);
    for (const [i, n] of plan.notifications.entries()) {
      const rk = blr[i]!.periods.find((p) => p.key === 'rahu-kaal')!;
      expect(n.eventAt).toBe(rk.start);
      expect(Date.parse(rk.start) - n.fireAtMs).toBe(15 * 60_000);
      expect(n.timeZone).toBe('Asia/Kolkata');
    }
    // Bengaluru's Rahu Kaal differs from Delhi's: the rule really uses its own place.
    const delhiMonday = range(DELHI, '2026-01-12', 1)[0]!.periods.find((p) => p.key === 'rahu-kaal')!;
    expect(plan.notifications[0]!.eventAt).not.toBe(delhiMonday.start);
  });

  it('says the times are Bengaluru times and gives the absolute window', () => {
    const first = plan.notifications[0]!;
    expect(first.params.place).toBe('Bengaluru');
    expect(text(first)).toMatch(/^Rahu Kaal begins at \d{2}:\d{2} and lasts until \d{2}:\d{2} \(Bengaluru time\)$/);
    expect(text(first)).not.toMatch(/min/);
  });

  it('reports what is planned', () => {
    expect(plan.summary).toMatchObject({ count: 5, capped: false, unplacedRules: [], skippedQuietHours: {} });
    expect(plan.summary.next?.id).toBe(plan.notifications[0]!.id);
  });
});

describe('product scenario: daily Panchang at 7 AM', () => {
  it('fires at 07:00 local time with sunrise, sunset and Rahu Kaal in the body', () => {
    const now = Date.parse('2026-01-12T00:00:00+05:30');
    const rule: NotificationRule = { id: 'daily', kind: 'daily-summary', at: '07:00', enabled: true };
    const data = appData({ notificationRules: [rule], preferences: { ...defaultAppData().preferences, place: DELHI } });
    const plan = planRemindersForData(data, { now, deviceZone: 'Asia/Kolkata' });
    expect(plan.notifications).toHaveLength(7);
    expect(plan.notifications.map((n) => n.fireAt)).toEqual(
      ['12', '13', '14', '15', '16', '17', '18'].map((d) => `2026-01-${d}T07:00:00+05:30`),
    );
    const day = range(DELHI, '2026-01-12', 1)[0]!;
    const first = plan.notifications[0]!;
    expect(first.messageKey).toBe('notify.daily');
    expect(first.params).toMatchObject({
      date: '2026-01-12',
      tithi: day.tithi[0]!.key,
      nakshatra: day.nakshatra[0]!.key,
      sunrise: day.sun.sunrise,
      sunset: day.sun.sunset,
      rahuStart: day.periods.find((p) => p.key === 'rahu-kaal')!.start,
    });
    // Default place and device in the same zone: no "(place time)" suffix.
    expect(first.params.place).toBeUndefined();
    expect(text(first)).toMatch(/^Today’s Panchang: .+\. Sunrise 07:1\d, sunset 17:\d\d, Rahu Kaal \d\d:\d\d–\d\d:\d\d$/);
  });
});

describe('quiet hours are judged in the device’s zone (NOTIF-06, NOTIF-11)', () => {
  const now = Date.parse('2026-01-12T00:00:00+05:30');
  const days = range(BENGALURU, '2026-01-11', 9);
  const rk: NotificationRule = { id: 'rk', kind: 'period', period: 'rahu-kaal', minutesBefore: 10, enabled: true };
  const quietHours = { start: '22:00', end: '06:00' };

  it('a traveller in New York is not woken by Bengaluru’s afternoon Rahu Kaal', () => {
    // Rahu Kaal in Bengaluru is 08:00–16:30 IST, i.e. 21:30–06:00 in New York (EST).
    const home = planReminders({ rules: [rk], days, placeName: 'Bengaluru', now, quietHours });
    const away = planReminders({ rules: [rk], days, placeName: 'Bengaluru', now, quietHours, deviceZone: 'America/New_York' });
    expect(home.notifications).toHaveLength(7);
    const inNewYork = (n: PlannedNotification) => Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'America/New_York' }).format(n.fireAtMs));
    for (const n of away.notifications) expect(inNewYork(n) >= 6 && inNewYork(n) < 22).toBe(true);
    expect(away.notifications.length + (away.summary.skippedQuietHours.rk ?? 0)).toBe(7);
    expect(away.summary.skippedQuietHours.rk).toBeGreaterThan(0);
    // The body says whose clock the times are on.
    for (const n of away.notifications) expect(n.params.place).toBe('Bengaluru');
  });

  it('suppressed reminders are counted, and a rule can opt out of quiet hours', () => {
    const bm: NotificationRule = { id: 'bm', kind: 'period', period: 'brahma-muhurta', minutesBefore: 0, enabled: true };
    const muted = planReminders({ rules: [bm], days, now, quietHours, deviceZone: 'Asia/Kolkata' });
    expect(muted.notifications).toHaveLength(0);
    expect(muted.summary.skippedQuietHours.bm).toBe(7);
    const early = planReminders({ rules: [{ ...bm, ignoreQuietHours: true }], days, now, quietHours, deviceZone: 'Asia/Kolkata' });
    expect(early.notifications).toHaveLength(7);
    expect(early.summary.skippedQuietHours).toEqual({});
  });

  it('helpers for rule editors: clock times in quiet hours, and the end of quiet hours', () => {
    expect(clockTimeInQuietHours('05:30', quietHours)).toBe(true);
    expect(clockTimeInQuietHours('07:00', quietHours)).toBe(false);
    const t = Date.parse('2026-01-12T23:15:00+05:30');
    expect(new Date(afterQuietHours(t, quietHours, 'Asia/Kolkata')).toISOString()).toBe('2026-01-13T00:30:00.000Z'); // 06:00 IST
    expect(afterQuietHours(Date.parse('2026-01-12T12:00:00+05:30'), quietHours, 'Asia/Kolkata')).toBe(Date.parse('2026-01-12T12:00:00+05:30'));
  });
});

describe('vriddhi tithi gives one reminder (NOTIF-07)', () => {
  // Bengaluru, May 2026: Shukla Ekadashi runs 2026-05-26 05:11 to 2026-05-27 06:22 IST and
  // so prevails at both sunrises (05:52 on each day): a vriddhi tithi.
  const days = range(BENGALURU, '2026-05-24', 5);
  const ekadashiDays = days.filter((d) => observedTithis(d).some((t) => t.key === 'ekadashi')).map((d) => d.date);
  const eve: NotificationRule = { id: 'e', kind: 'tithi', tithi: 'ekadashi', paksha: 'any', daysBefore: 1, at: '19:00', enabled: true };
  const now = Date.parse('2026-05-24T00:00:00+05:30');

  it('the udaya rule marks both days (the case being guarded)', () => {
    expect(ekadashiDays).toEqual(['2026-05-26', '2026-05-27']);
  });

  it('only the eve of the first day is announced', () => {
    const plan = planReminders({ rules: [eve], days, now, quietHours: null });
    expect(plan.notifications.map((n) => [n.fireAt, n.params.date])).toEqual([['2026-05-25T19:00:00+05:30', '2026-05-26']]);
    expect(text(plan.notifications[0]!)).toMatch(/^Tomorrow, .*26 May.*, is Ekadashi \(Shukla Paksha\)\. Tithi: 05:11 – 06:22 \(next day\)$/);
  });

  it('also when the first vriddhi day is not in the list of days', () => {
    const later = range(BENGALURU, '2026-05-27', 2);
    const today: NotificationRule = { ...eve, daysBefore: 0, at: '07:00' };
    const plan = planReminders({ rules: [today], days: later, now, quietHours: null });
    expect(plan.notifications).toHaveLength(0);
  });
});

describe('Sankranti reminders', () => {
  const days = range(DELHI, '2026-01-10', 40);
  const now = Date.parse('2026-01-10T00:00:00+05:30');

  it('announce Makara Sankranti at the ingress instant (2026-01-14 15:07 IST, Lahiri)', () => {
    const rule: NotificationRule = { id: 's', kind: 'sankranti', signs: ['makara'], daysBefore: 0, at: '08:00', enabled: true };
    const plan = planReminders({ rules: [rule], days, now, quietHours: null, horizonMs: 40 * 86_400_000 });
    expect(plan.notifications).toHaveLength(1);
    const n = plan.notifications[0]!;
    expect(n.fireAt).toBe('2026-01-14T08:00:00+05:30');
    expect(n.eventAt).toBe('2026-01-14T15:07:10+05:30');
    expect(text(n)).toBe('Sankranti today: the Sun enters sidereal Makara (Capricorn) at 15:07');
  });

  it('without a sign filter every ingress is announced once, the day before when asked', () => {
    const rule: NotificationRule = { id: 'all', kind: 'sankranti', daysBefore: 1, at: '19:00', enabled: true };
    const plan = planReminders({ rules: [rule], days, now, quietHours: null, horizonMs: 40 * 86_400_000 });
    expect(plan.notifications.map((n) => [n.params.sign, n.fireAt])).toEqual([
      ['makara', '2026-01-13T19:00:00+05:30'],
      ['kumbha', '2026-02-12T19:00:00+05:30'], // ingress 2026-02-13 04:08 IST
    ]);
  });
});

describe('planning window and limits', () => {
  it('keeps an eve-of-tithi reminder that falls inside the horizon (NOTIF-12)', () => {
    // Audit case: now 2026-01-06 20:00 IST, 7-day horizon ends 2026-01-13 20:00 IST; the eve of
    // the 2026-01-14 Ekadashi (19:00 on the 13th) was lost with a 9-day window.
    const now = Date.parse('2026-01-06T20:00:00+05:30');
    const rule: NotificationRule = { id: 'e', kind: 'tithi', tithi: 'ekadashi', paksha: 'any', daysBefore: 1, at: '19:00', enabled: true };
    const data = appData({ notificationRules: [rule], preferences: { ...defaultAppData().preferences, place: BENGALURU } });
    const plan = planRemindersForData(data, { now });
    expect(plan.notifications.map((n) => n.fireAt)).toEqual(['2026-01-13T19:00:00+05:30']);
  });

  it('caps the queue, says so, and ends it with a notice to open the app (NOTIF-02)', () => {
    const now = Date.parse('2026-01-12T00:00:00+05:30');
    const rules: NotificationRule[] = [
      { id: 'rk', kind: 'period', period: 'rahu-kaal', minutesBefore: 10, enabled: true },
      { id: 'ab', kind: 'period', period: 'abhijit-muhurta', minutesBefore: 0, enabled: true },
      { id: 'ss', kind: 'sun', event: 'sunset', minutesBefore: 0, enabled: true },
    ];
    const data = appData({ notificationRules: rules, preferences: { ...defaultAppData().preferences, place: DELHI } });
    const plan = planRemindersForData(data, { now, maxCount: 10, refreshNotice: true, deviceZone: 'Asia/Kolkata' });
    expect(plan.notifications).toHaveLength(10);
    expect(plan.summary.count).toBe(9);
    expect(plan.summary.capped).toBe(true);
    const reminders = plan.notifications.filter((n) => n.kind !== 'refresh');
    expect(plan.summary.coveredUntilMs).toBe(reminders[reminders.length - 1]!.fireAtMs);
    const refresh = plan.notifications.find((n) => n.kind === 'refresh')!;
    expect(refresh.fireAtMs).toBeLessThan(plan.summary.coveredUntilMs!);
    expect(refresh.fireAtMs).toBeGreaterThan(reminders[0]!.fireAtMs);
    expect(text(refresh)).toMatch(/^Reminders are planned until .+\. Open Astro Guru to plan the next ones\.$/);
    // Sorted, unique ids.
    expect(new Set(plan.notifications.map((n) => n.id)).size).toBe(10);
    expect(plan.notifications.map((n) => n.fireAtMs)).toEqual([...plan.notifications.map((n) => n.fireAtMs)].sort((a, b) => a - b));
  });

  it('without a default place, rules that need it are reported, rules with their own place still work', () => {
    const now = Date.parse('2026-01-12T00:00:00+05:30');
    const rules: NotificationRule[] = [
      { id: 'needs-default', kind: 'daily-summary', at: '07:00', enabled: true },
      { id: 'own-place', kind: 'daily-summary', at: '07:00', enabled: true, place: BENGALURU },
    ];
    const plan = planRemindersForData(appData({ notificationRules: rules }), { now });
    expect(plan.summary.unplacedRules).toEqual(['needs-default']);
    expect(new Set(plan.notifications.map((n) => n.ruleId))).toEqual(new Set(['own-place']));
  });

  it('shares computed days between rules at the same place', () => {
    const renamed: Place = { ...BENGALURU, name: 'Bangalore' };
    expect(placeKey(BENGALURU)).toBe(placeKey(renamed));
    expect(placeKey(BENGALURU)).not.toBe(placeKey(DELHI));
  });
});

describe('saved Muhurat reminders', () => {
  const saved: SavedMuhurat = {
    id: 'm1',
    title: 'Griha pravesh',
    start: '2026-01-15T10:05:00+05:30',
    end: '2026-01-15T11:40:00+05:30',
    date: '2026-01-15',
    place: BENGALURU,
    facts: { vara: 'thursday', tithis: ['dwadashi'], nakshatras: ['jyeshtha'], preferred: ['abhijit-muhurta'], bestScore: 2 },
    remindMinutesBefore: 60,
    savedAt: '2026-01-10T09:00:00+05:30',
  };

  it('fires the chosen lead before the window and names it', () => {
    const now = Date.parse('2026-01-12T00:00:00+05:30');
    const plan = planRemindersForData(appData({ savedMuhurats: [saved] }), { now, deviceZone: 'Asia/Kolkata' });
    expect(plan.notifications).toHaveLength(1);
    const n = plan.notifications[0]!;
    expect(n).toMatchObject({ id: 'muhurat:m1:2026-01-15T10:05:00+05:30', kind: 'muhurat', fireAt: '2026-01-15T09:05:00+05:30', date: '2026-01-15' });
    expect(text(n)).toMatch(/^Your saved Muhurat “Griha pravesh”: .*15 Jan.*, 10:05 – 11:40 \(Bengaluru time\)$/);
  });

  it('no reminder when none was asked for, or once the window has passed', () => {
    const now = Date.parse('2026-01-12T00:00:00+05:30');
    expect(planRemindersForData(appData({ savedMuhurats: [{ ...saved, remindMinutesBefore: null }] }), { now }).notifications).toHaveLength(0);
    expect(planRemindersForData(appData({ savedMuhurats: [saved] }), { now: Date.parse('2026-01-16T00:00:00+05:30') }).notifications).toHaveLength(0);
  });
});

describe('weekday filter', () => {
  it('uses the civil date of the rule’s place', () => {
    // Sunday-only sunrise reminder in Bengaluru; the device is in Los Angeles, where the
    // Sunday sunrise in Bengaluru is still Saturday evening.
    const now = Date.parse('2026-01-12T00:00:00+05:30');
    const rule: NotificationRule = { id: 'sun', kind: 'sun', event: 'sunrise', minutesBefore: 0, enabled: true, weekdays: [0], place: BENGALURU };
    const plan = planRemindersForData(appData({ notificationRules: [rule], preferences: { ...defaultAppData().preferences, quietHours: null } }), {
      now,
      deviceZone: 'America/Los_Angeles',
    });
    expect(plan.notifications).toHaveLength(1);
    expect(localDateOf(plan.notifications[0]!.fireAtMs, 'Asia/Kolkata')).toBe('2026-01-18'); // a Sunday
  });
});
