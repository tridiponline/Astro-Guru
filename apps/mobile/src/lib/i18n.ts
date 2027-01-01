import { useCallback } from 'react';
import { formatCivilDate, formatRangeOnDay, formatRangePartsOnDay, formatTimeOnDay, interpolate, lookup, type Locale } from '@astro-guru/i18n';
import { useAppStore } from './store';

export function useLocale(): Locale {
  return useAppStore((s) => s.preferences.language);
}

/** Translate a dotted key with optional {{params}}. */
export function useT() {
  const locale = useLocale();
  return useCallback(
    (key: string, params?: Record<string, string | number>) => (params ? interpolate(lookup(locale, key), params) : lookup(locale, key)),
    [locale],
  );
}

/** Time formatter for a Panchang day: locale, 12/24 h, the place's zone, "(next day)" markers. */
export function useTimeFormatter(timeZone: string, referenceDate: string) {
  const locale = useLocale();
  const hour12 = useAppStore((s) => s.preferences.timeFormat === '12h');
  return useCallback((iso: string | null) => (iso ? formatTimeOnDay(iso, referenceDate, { locale, timeZone, hour12 }) : '—'), [locale, timeZone, hour12, referenceDate]);
}

/** Start–end formatter for a Panchang day; the day marker appears once. */
export function useRangeFormatter(timeZone: string, referenceDate: string) {
  const locale = useLocale();
  const hour12 = useAppStore((s) => s.preferences.timeFormat === '12h');
  return useCallback(
    (startIso: string, endIso: string) => formatRangeOnDay(startIso, endIso, referenceDate, { locale, timeZone, hour12 }),
    [locale, timeZone, hour12, referenceDate],
  );
}

/** Start and end times with their day markers kept apart, for layouts that must not break inside a time. */
export function useRangeParts(timeZone: string, referenceDate: string) {
  const locale = useLocale();
  const hour12 = useAppStore((s) => s.preferences.timeFormat === '12h');
  return useCallback(
    (startIso: string, endIso: string) => formatRangePartsOnDay(startIso, endIso, referenceDate, { locale, timeZone, hour12 }),
    [locale, timeZone, hour12, referenceDate],
  );
}

const NBSP = '\u00A0';
const glue = (s: string) => s.replace(/\s/g, NBSP);

/**
 * A clock-time range as one string that can break only around the dash:
 * spaces inside each time and its day marker are non-breaking. Same words as
 * useRangeFormatter.
 */
export function useRangeText(timeZone: string, referenceDate: string) {
  const parts = useRangeParts(timeZone, referenceDate);
  const t = useT();
  return useCallback(
    (startIso: string, endIso: string) => {
      const p = parts(startIso, endIso);
      const start = glue(p.startMarker ? `${p.start} ${p.startMarker}` : p.start);
      const end = glue(p.endMarker ? `${p.end} ${p.endMarker}` : p.end);
      const range = t('common.range', { start, end });
      return p.sharedMarker ? `${range}${NBSP}${glue(p.sharedMarker)}` : range;
    },
    [parts, t],
  );
}

export function useDateFormatter() {
  const locale = useLocale();
  return useCallback((date: string, style: 'long' | 'medium' = 'long') => formatCivilDate(date, locale, style), [locale]);
}

/** Start–end formatter whose day markers are relative to a date given per call. */
export function useDayRangeFormatter(timeZone: string) {
  const locale = useLocale();
  const hour12 = useAppStore((s) => s.preferences.timeFormat === '12h');
  return useCallback(
    (startIso: string, endIso: string, referenceDate: string) => formatRangeOnDay(startIso, endIso, referenceDate, { locale, timeZone, hour12 }),
    [locale, timeZone, hour12],
  );
}
