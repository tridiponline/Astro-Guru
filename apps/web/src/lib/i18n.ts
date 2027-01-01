'use client';

import { useCallback } from 'react';
import { formatCivilDate, formatRangeOnDay, formatRangePartsOnDay, formatTimeOnDay, interpolate, lookup, type Locale, type RangeParts } from '@astro-guru/i18n';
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

/** Time formatter for a Panchang day: user's locale and 12/24 h, the place's zone, "(next day)" markers. */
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

/**
 * Start–end parts for a Panchang day, so each time can be kept on one line
 * (TimeRange). Pass `referenceDate` per call for lists spanning several days.
 */
export function useRangeParts(timeZone: string, referenceDate?: string) {
  const locale = useLocale();
  const hour12 = useAppStore((s) => s.preferences.timeFormat === '12h');
  return useCallback(
    (startIso: string, endIso: string, ref?: string): RangeParts =>
      formatRangePartsOnDay(startIso, endIso, ref ?? referenceDate ?? startIso.slice(0, 10), { locale, timeZone, hour12 }),
    [locale, timeZone, hour12, referenceDate],
  );
}

export function useDateFormatter() {
  const locale = useLocale();
  return useCallback((date: string, style: 'long' | 'medium' = 'long') => formatCivilDate(date, locale, style), [locale]);
}

/** Start–end formatter whose day markers are relative to a date given per call (lists that span several days). */
export function useDayRangeFormatter(timeZone: string) {
  const locale = useLocale();
  const hour12 = useAppStore((s) => s.preferences.timeFormat === '12h');
  return useCallback(
    (startIso: string, endIso: string, referenceDate: string) => formatRangeOnDay(startIso, endIso, referenceDate, { locale, timeZone, hour12 }),
    [locale, timeZone, hour12],
  );
}
