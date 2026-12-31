'use client';

import { useCallback } from 'react';
import { civilDateInZone, formatCivilDate, formatTime, interpolate, lookup, type Locale } from '@astro-guru/i18n';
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

/** Time formatter bound to the user's locale, 12/24h preference and a place's zone. */
export function useTimeFormatter(timeZone: string, referenceDate?: string) {
  const locale = useLocale();
  const hour12 = useAppStore((s) => s.preferences.timeFormat === '12h');
  const t = useT();
  return useCallback(
    (iso: string | null) => {
      if (!iso) return '—';
      const text = formatTime(iso, { locale, timeZone, hour12 });
      if (!referenceDate) return text;
      const d = civilDateInZone(iso, timeZone);
      if (d > referenceDate) return `${text} ${t('common.nextDay')}`;
      if (d < referenceDate) return `${text} ${t('common.previousDay')}`;
      return text;
    },
    [locale, timeZone, hour12, referenceDate, t],
  );
}

/**
 * Formats a start–end span. The day marker is attached once: to the end
 * when only the end crosses midnight, after the whole range when both ends
 * fall on the same other day.
 */
export function useRangeFormatter(timeZone: string, referenceDate: string) {
  const locale = useLocale();
  const hour12 = useAppStore((s) => s.preferences.timeFormat === '12h');
  const t = useT();
  return useCallback(
    (startIso: string, endIso: string) => {
      const marker = (iso: string) => {
        const d = civilDateInZone(iso, timeZone);
        return d > referenceDate ? t('common.nextDay') : d < referenceDate ? t('common.previousDay') : '';
      };
      const s = formatTime(startIso, { locale, timeZone, hour12 });
      const e = formatTime(endIso, { locale, timeZone, hour12 });
      const ms = marker(startIso);
      const me = marker(endIso);
      if (ms && ms === me) return `${t('common.range', { start: s, end: e })} ${me}`;
      return t('common.range', { start: ms ? `${s} ${ms}` : s, end: me ? `${e} ${me}` : e });
    },
    [locale, timeZone, hour12, referenceDate, t],
  );
}

export function useDateFormatter() {
  const locale = useLocale();
  return useCallback((date: string, style: 'long' | 'medium' = 'long') => formatCivilDate(date, locale, style), [locale]);
}
