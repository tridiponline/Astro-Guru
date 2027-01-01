import { describe, expect, it } from 'vitest';
import ICAL from 'ical.js';
import { lookup } from '@astro-guru/i18n';
import { buildIcs, savedMuhuratToEvent } from '../src/ics';
import type { Place, SavedMuhurat } from '../src/schemas';

const BENGALURU: Place = { name: 'Bengaluru', latitude: 12.9716, longitude: 77.5946, timeZone: 'Asia/Kolkata', countryCode: 'IN' };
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
const label = (k: string) => lookup('en', k);
const parse = (ics: string) => new ICAL.Component(ICAL.parse(ics)).getAllSubcomponents('vevent');

describe('saved Muhurat calendar export (audit PROD-7, NOTIF-15)', () => {
  it('writes the window with its reasons and an alarm an independent parser reads back', () => {
    const ics = buildIcs([savedMuhuratToEvent(saved, { label, footer: 'Lahiri ayanamsa' })], { calendarName: 'Astro Guru', now: new Date('2026-01-10T00:00:00Z') });
    const [v] = parse(ics);
    const ev = new ICAL.Event(v!);
    expect(ev.summary).toBe('Griha pravesh');
    expect(ev.uid).toBe('muhurat-m1@astro-guru');
    expect(ev.startDate.toJSDate().getTime()).toBe(Date.parse(saved.start));
    expect(ev.endDate.toJSDate().getTime()).toBe(Date.parse(saved.end));
    expect(ev.location).toBe('Bengaluru');
    expect(ev.description.split('\n')).toEqual([
      'Weekday: Thursday (Guruvar)',
      'Tithi: Dwadashi',
      'Nakshatra: Jyeshtha',
      'Falls within: Abhijit Muhurta',
      'Lahiri ayanamsa',
    ]);
    const alarm = v!.getFirstSubcomponent('valarm')!;
    expect(alarm.getFirstPropertyValue('action')).toBe('DISPLAY');
    expect(alarm.getFirstPropertyValue('description')).toBe('Griha pravesh');
    expect((alarm.getFirstPropertyValue('trigger') as ICAL.Duration).toSeconds()).toBe(-3600);
  });

  it('keeps the same UID when exported again, and has no alarm when no reminder was chosen', () => {
    const again = savedMuhuratToEvent({ ...saved, title: 'Griha pravesh (new time)', remindMinutesBefore: null }, { label });
    expect(again.uid).toBe('muhurat-m1@astro-guru');
    const [v] = parse(buildIcs([again], { calendarName: 'Astro Guru' }));
    expect(v!.getFirstSubcomponent('valarm')).toBeNull();
  });

  it('an alarm at the start is written as a zero trigger', () => {
    const [v] = parse(buildIcs([savedMuhuratToEvent({ ...saved, remindMinutesBefore: 0 }, { label })], { calendarName: 'Astro Guru' }));
    expect((v!.getFirstSubcomponent('valarm')!.getFirstPropertyValue('trigger') as ICAL.Duration).toSeconds()).toBe(0);
  });

  it('uses Hindi labels when given them', () => {
    const e = savedMuhuratToEvent(saved, { label: (k) => lookup('hi', k) });
    expect(e.description).toContain('इस काल के भीतर');
  });
});
