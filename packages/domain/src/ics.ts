import type { Panchang, PeriodKey, TithiKey } from '@astro-guru/astrology-engine';
import { observedTithis } from './notifications';
import type { SavedMuhurat } from './schemas';

/**
 * iCalendar (RFC 5545) export. Timed events are written in UTC ("Z" form)
 * so every calendar app places them correctly without VTIMEZONE blocks;
 * observance days are all-day events (VALUE=DATE). Lines are folded at
 * 75 octets without splitting UTF-8 sequences, and text is escaped.
 */

interface EventBase {
  /** Stable across exports, so re-importing updates the event instead of duplicating it. */
  uid: string;
  title: string;
  description?: string;
  location?: string;
  /** Add a display alarm this many minutes before the start (0: at the start). */
  alarmMinutesBefore?: number;
}
export type CalendarEvent =
  | (EventBase & { allDay?: false; start: string; end: string })
  | (EventBase & { allDay: true; date: string });

export interface IcsOptions {
  calendarName: string;
  now?: Date;
  productId?: string;
}

export function escapeText(s: string): string {
  // Any line break (CRLF, LF or a bare CR) becomes \n; other control characters
  // are dropped, so text can never start a new property line.
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
}

const encoder = new TextEncoder();

/** Fold a content line to ≤ 75 octets per physical line (RFC 5545 §3.1). */
export function foldLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let currentBytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = encoder.encode(ch).length;
    if (currentBytes + b > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
      limit = 74; // continuation lines start with a space
    }
    current += ch;
    currentBytes += b;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function dateValue(date: string): string {
  return date.replace(/-/g, '');
}

function nextDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

export function buildIcs(events: CalendarEvent[], opts: IcsOptions): string {
  const stamp = utcStamp((opts.now ?? new Date()).getTime());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${opts.productId ?? '-//Astro Guru//Panchang Export//EN'}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(opts.calendarName)}`,
  ];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stamp}`);
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${dateValue(e.date)}`, `DTEND;VALUE=DATE:${dateValue(nextDate(e.date))}`, 'TRANSP:TRANSPARENT');
    } else {
      lines.push(`DTSTART:${utcStamp(Date.parse(e.start))}`, `DTEND:${utcStamp(Date.parse(e.end))}`);
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    if (e.alarmMinutesBefore !== undefined) {
      const m = Math.max(0, Math.round(e.alarmMinutesBefore));
      // RFC 5545 §3.6.6: a DISPLAY alarm needs ACTION, DESCRIPTION and TRIGGER.
      lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(e.title)}`, `TRIGGER:${m === 0 ? 'PT0M' : `-PT${m}M`}`, 'END:VALARM');
    }
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

export interface PanchangEventOptions {
  /** Time periods to export as timed events, e.g. ['rahu-kaal', 'abhijit-muhurta']. */
  periods?: PeriodKey[];
  /** Tithis to export as all-day observance events, e.g. ['ekadashi', 'purnima']. */
  tithis?: TithiKey[];
  /**
   * Localized label for a namespaced key (from @astro-guru/i18n), called with
   * `period.<key>`, `tithi.<key>`, `paksha.<key>`, `quality.<key>` and `term.tithi`.
   */
  label: (key: string) => string;
  /** Place name for LOCATION and a stable UID namespace. */
  placeName: string;
  /** Text appended to every description (e.g. method summary). */
  footer?: string;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function panchangToEvents(days: Panchang[], opts: PanchangEventOptions): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  const ns = slug(opts.placeName) || 'place';
  for (const day of days) {
    for (const p of day.periods) {
      if (!opts.periods?.includes(p.key)) continue;
      if (p.note === 'not-observed-on-wednesday') continue;
      events.push({
        uid: `${p.key}-${p.start.replace(/[^0-9]/g, '')}-${ns}@astro-guru`,
        title: opts.label(`period.${p.key}`),
        description: [opts.label(`quality.${p.quality}`), opts.footer].filter(Boolean).join('\n'),
        location: opts.placeName,
        start: p.start,
        end: p.end,
      });
    }
    for (const t of observedTithis(day)) {
      if (!opts.tithis?.includes(t.key)) continue;
      events.push({
        uid: `tithi-${t.number}-${day.date}-${ns}@astro-guru`,
        title: `${opts.label(`tithi.${t.key}`)} (${opts.label(`paksha.${t.paksha}`)})`,
        description: [`${opts.label('term.tithi')}: ${t.start} – ${t.end}`, opts.footer].filter(Boolean).join('\n'),
        location: opts.placeName,
        allDay: true,
        date: day.date,
      });
    }
  }
  return events;
}

export interface SavedMuhuratEventOptions {
  /**
   * Localized label for a namespaced key (from @astro-guru/i18n), called with
   * `vara.<key>`, `tithi.<key>`, `nakshatra.<key>`, `period.<key>`,
   * `term.vara`, `term.tithi`, `term.nakshatra` and `muhurat.preferredIn`.
   */
  label: (key: string) => string;
  /** Text appended to the description (e.g. the method summary). */
  footer?: string;
}

/**
 * A saved Muhurat window as a calendar event. The description says why the
 * window qualified (weekday, tithi, nakshatra, preferred periods it falls
 * in), using only the facts stored with it. The UID depends only on the
 * saved item's id, so exporting again updates the same event; the alarm
 * follows the item's own reminder.
 */
export function savedMuhuratToEvent(m: SavedMuhurat, opts: SavedMuhuratEventOptions): CalendarEvent {
  const list = (ns: string, keys: readonly string[]) => keys.map((k) => opts.label(`${ns}.${k}`)).join(', ');
  const facts = [
    `${opts.label('term.vara')}: ${opts.label(`vara.${m.facts.vara}`)}`,
    m.facts.tithis.length ? `${opts.label('term.tithi')}: ${list('tithi', m.facts.tithis)}` : '',
    m.facts.nakshatras.length ? `${opts.label('term.nakshatra')}: ${list('nakshatra', m.facts.nakshatras)}` : '',
    m.facts.preferred.length ? `${opts.label('muhurat.preferredIn')}: ${list('period', m.facts.preferred)}` : '',
  ];
  const event: CalendarEvent = {
    uid: `muhurat-${slug(m.id) || 'item'}@astro-guru`,
    title: m.title,
    description: [...facts, opts.footer ?? ''].filter(Boolean).join('\n'),
    location: m.place.name,
    start: m.start,
    end: m.end,
  };
  if (m.remindMinutesBefore !== null) event.alarmMinutesBefore = m.remindMinutesBefore;
  return event;
}
