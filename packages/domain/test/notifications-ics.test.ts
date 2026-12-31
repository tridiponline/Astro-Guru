import { describe, expect, it } from 'vitest';
import ICAL from 'ical.js';
import { computePanchangRange } from '@astro-guru/astrology-engine';
import { inQuietHours, observedTithis, planNotifications } from '../src/notifications';
import { buildIcs, escapeText, foldLine, panchangToEvents } from '../src/ics';
import type { NotificationRule } from '../src/schemas';

const DELHI = { latitude: 28.6139, longitude: 77.209 };
const week = computePanchangRange({ startDate: '2026-01-12', days: 7, location: DELHI, timeZone: 'Asia/Kolkata' });
const label = (k: string) => `L:${k}`;

describe('observance days (udaya tithi)', () => {
  it('Shattila Ekadashi (Krishna 11) is observed on 2026-01-14 in Delhi', () => {
    const ekadashiDays = week.filter((d) => observedTithis(d).some((t) => t.key === 'ekadashi'));
    expect(ekadashiDays.map((d) => d.date)).toEqual(['2026-01-14']);
  });
});

describe('notification planning', () => {
  const now = Date.parse('2026-01-12T00:00:00+05:30');

  it('schedules a reminder the evening before Ekadashi at 19:00 local time', () => {
    const rules: NotificationRule[] = [{ id: 'e', kind: 'tithi', tithi: 'ekadashi', paksha: 'any', daysBefore: 1, at: '19:00', enabled: true }];
    const plan = planNotifications({ rules, days: week, now, quietHours: null });
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ fireAt: '2026-01-13T19:00:00+05:30', messageKey: 'notify.tithi.tomorrow', id: 'e:2026-01-14:26' });
  });

  it('schedules Rahu Kaal reminders N minutes before each start, honours quiet hours and disabled rules', () => {
    const rules: NotificationRule[] = [
      { id: 'rk', kind: 'period', period: 'rahu-kaal', minutesBefore: 10, enabled: true },
      { id: 'off', kind: 'sun', event: 'sunrise', minutesBefore: 0, enabled: false },
      { id: 'bm', kind: 'period', period: 'brahma-muhurta', minutesBefore: 0, enabled: true },
    ];
    const plan = planNotifications({ rules, days: week, now, quietHours: { start: '22:00', end: '06:00' } });
    const rk = plan.filter((p) => p.ruleId === 'rk');
    expect(rk).toHaveLength(7);
    for (const n of rk) {
      expect(Date.parse(n.eventAt!) - n.fireAtMs).toBe(10 * 60_000);
    }
    // Brahma Muhurta starts ~05:27 in January Delhi: inside quiet hours, so skipped.
    expect(plan.some((p) => p.ruleId === 'bm')).toBe(false);
    expect(plan.some((p) => p.ruleId === 'off')).toBe(false);
    // Sorted and ids unique
    expect(new Set(plan.map((p) => p.id)).size).toBe(plan.length);
    expect(plan.map((p) => p.fireAtMs)).toEqual([...plan.map((p) => p.fireAtMs)].sort((a, b) => a - b));
  });

  it('skips Abhijit on Wednesdays (traditionally not observed)', () => {
    const rules: NotificationRule[] = [{ id: 'ab', kind: 'period', period: 'abhijit-muhurta', minutesBefore: 0, enabled: true }];
    const plan = planNotifications({ rules, days: week, now, quietHours: null });
    expect(plan).toHaveLength(6);
    expect(plan.some((p) => p.fireAt.startsWith('2026-01-14'))).toBe(false); // 14 Jan 2026 is a Wednesday
  });

  it('keeps local wall-clock times across a DST change (New York, March 2026)', () => {
    const ny = computePanchangRange({ startDate: '2026-03-07', days: 3, location: { latitude: 40.7128, longitude: -74.006 }, timeZone: 'America/New_York' });
    const rules: NotificationRule[] = [{ id: 'd', kind: 'daily-summary', at: '07:00', enabled: true }];
    const plan = planNotifications({ rules, days: ny, now: Date.parse('2026-03-06T00:00:00Z'), quietHours: null });
    expect(plan.map((p) => p.fireAt)).toEqual(['2026-03-07T07:00:00-05:00', '2026-03-08T07:00:00-04:00', '2026-03-09T07:00:00-04:00']);
  });

  it('caps the number of pending notifications and drops past ones', () => {
    const rules: NotificationRule[] = [{ id: 'h', kind: 'period', period: 'dur-muhurtam', minutesBefore: 0, enabled: true }];
    const later = Date.parse('2026-01-15T00:00:00+05:30');
    const plan = planNotifications({ rules, days: week, now: later, quietHours: null, maxCount: 3 });
    expect(plan).toHaveLength(3);
    expect(plan.every((p) => p.fireAtMs > later)).toBe(true);
  });

  it('quiet hours wrap around midnight', () => {
    const q = { start: '22:00', end: '06:00' };
    expect(inQuietHours('2026-01-15T23:30:00+05:30', q)).toBe(true);
    expect(inQuietHours('2026-01-15T05:59:00+05:30', q)).toBe(true);
    expect(inQuietHours('2026-01-15T06:00:00+05:30', q)).toBe(false);
    expect(inQuietHours('2026-01-15T12:00:00+05:30', { start: '09:00', end: '17:00' })).toBe(true);
  });
});

describe('ICS export (validated with ical.js)', () => {
  it('produces a calendar that an independent parser reads back exactly', () => {
    const events = panchangToEvents(week, {
      periods: ['rahu-kaal', 'abhijit-muhurta'],
      tithis: ['ekadashi', 'purnima', 'amavasya'],
      label,
      placeName: 'New Delhi, India',
      footer: 'Lahiri ayanamsa; sunrise = upper limb with refraction',
    });
    const ics = buildIcs(events, { calendarName: 'Astro Guru — Panchang', now: new Date('2026-01-01T00:00:00Z') });
    expect(ics.includes('\r\n')).toBe(true);
    expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);

    const comp = new ICAL.Component(ICAL.parse(ics));
    const vevents = comp.getAllSubcomponents('vevent');
    expect(vevents).toHaveLength(events.length);
    // 7 Rahu Kaal + 6 Abhijit (Wednesday skipped) + Ekadashi (14 Jan) + Amavasya
    // (prevails at sunrise on 18 Jan; the new moon is 19 Jan 01:22 IST)
    expect(vevents).toHaveLength(15);
    const allDay = vevents.map((v) => new ICAL.Event(v)).filter((e) => e.startDate.isDate);
    expect(allDay.map((e) => [e.summary, e.startDate.toString()])).toEqual([
      ['L:tithi.ekadashi (L:paksha.krishna)', '2026-01-14'],
      ['L:tithi.amavasya (L:paksha.krishna)', '2026-01-18'],
    ]);

    const rahu = week[0]!.periods.find((p) => p.key === 'rahu-kaal')!;
    const first = vevents.map((v) => new ICAL.Event(v)).find((e) => e.summary === 'L:period.rahu-kaal')!;
    expect(first.startDate.toJSDate().getTime()).toBe(Date.parse(rahu.start));
    expect(first.endDate.toJSDate().getTime()).toBe(Date.parse(rahu.end));
    expect(first.location).toBe('New Delhi, India');

    const ekadashi = vevents.map((v) => new ICAL.Event(v)).find((e) => e.summary.startsWith('L:tithi.ekadashi'))!;
    expect(ekadashi.startDate.isDate).toBe(true);
    expect(ekadashi.startDate.toString()).toBe('2026-01-14');
    expect(ekadashi.description).toContain('Lahiri ayanamsa; sunrise');
  });

  it('escapes text and folds long multi-byte lines without breaking characters', () => {
    expect(escapeText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    // A bare CR or other control character cannot start a new property line (SEC-13).
    expect(escapeText('x\rDTSTART:1\r\nEND\u0000\u001b')).toBe('x\\nDTSTART:1\\nEND');
    const long = `SUMMARY:${'राहु काल, शुभ; '.repeat(10)}`;
    const folded = foldLine(long);
    const physical = folded.split('\r\n');
    expect(physical.length).toBeGreaterThan(1);
    for (const l of physical) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
    expect(physical.map((l, i) => (i === 0 ? l : l.slice(1))).join('')).toBe(long);

    const ics = buildIcs([{ uid: 'x@astro-guru', title: 'Pūjā, vrat; note\nline 2', allDay: true, date: '2026-01-14' }], { calendarName: 'T' });
    const ev = new ICAL.Event(new ICAL.Component(ICAL.parse(ics)).getFirstSubcomponent('vevent')!);
    expect(ev.summary).toBe('Pūjā, vrat; note\nline 2');
  });
});
