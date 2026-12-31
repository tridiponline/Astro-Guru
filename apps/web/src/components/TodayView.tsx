'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { addDays, computePanchang, localDateOf, parseCivilDate } from '@astro-guru/astrology-engine';
import { useActions, useAppStore } from '@/lib/store';
import { useDateFormatter, useT } from '@/lib/i18n';
import { useNow } from '@/lib/useNow';
import { PanchangView } from './PanchangView';
import { PlacePicker } from './PlacePicker';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date inside the supported range (1900–2100). */
function isSupportedDate(s: string | null): s is string {
  if (!s || !DATE_RE.test(s) || s < '1900-01-01' || s > '2100-12-31') return false;
  try {
    parseCivilDate(s);
    return true;
  } catch {
    return false;
  }
}

export function TodayView() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const hydrated = useAppStore((s) => s.hydrated);
  const place = useAppStore((s) => s.preferences.place);
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const actions = useActions();
  const formatDate = useDateFormatter();
  const nowMs = useNow();

  const requested = params.get('date');
  const today = place && nowMs !== null ? localDateOf(nowMs, place.timeZone) : null;
  const date = isSupportedDate(requested) ? requested : today;

  const result = useMemo(() => {
    if (!place || !date) return null;
    try {
      return { ok: true as const, p: computePanchang({ date, location: place, timeZone: place.timeZone, options: { riseSet } }) };
    } catch (e) {
      return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
    }
  }, [place, date, riseSet]);

  if (!hydrated) {
    return <div className="card skeleton" aria-busy="true">{t('common.loading')}</div>;
  }

  if (!place) {
    return (
      <section className="card" aria-labelledby="choose-place">
        <h1 id="choose-place">{t('ui.choosePlaceTitle')}</h1>
        <p className="lede">{t('ui.choosePlaceLede')}</p>
        <PlacePicker autoFocus onSelect={(pl) => actions.setPreferences({ place: pl })} />
      </section>
    );
  }

  const go = (d: string) => router.replace(`/?date=${d}`, { scroll: false });

  return (
    <div className="stack">
      <div className="spread">
        <div>
          <h1>{date ? formatDate(date) : t('common.loading')}</h1>
          <p className="lede">
            {place.name}
            {place.region ? `, ${place.region}` : ''} ·{' '}
            <Link href="/settings#place">{t('ui.changePlace')}</Link>
          </p>
        </div>
        {date && (
          <nav aria-label={t('ui.dateNavigation')} className="row">
            <button type="button" className="button" onClick={() => go(addDays(date, -1))}>
              <span aria-hidden="true">‹</span> {t('common.previous')}
            </button>
            {today && date !== today && (
              <button type="button" className="button" onClick={() => go(today)}>
                {t('common.today')}
              </button>
            )}
            <button type="button" className="button" onClick={() => go(addDays(date, 1))}>
              {t('common.next')} <span aria-hidden="true">›</span>
            </button>
            <label className="visually-hidden" htmlFor="date-input">
              {t('term.date')}
            </label>
            <input id="date-input" type="date" value={date} min="1900-01-01" max="2100-12-31" onChange={(e) => isSupportedDate(e.target.value) && go(e.target.value)} />
          </nav>
        )}
      </div>
      {result?.ok === false && (
        <p className="notice error-text" role="alert">
          {t('common.error')}: {result.message}
        </p>
      )}
      {result?.ok && <PanchangView p={result.p} nowMs={date === today ? nowMs : null} />}
      <p className="muted">{t('disclaimer.observance')}</p>
    </div>
  );
}
