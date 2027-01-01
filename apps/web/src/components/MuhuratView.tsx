'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  localDateOf,
  MUHURAT_SKIP_REASONS,
  NAKSHATRA_KEYS,
  PREFERRABLE_PERIODS,
  rankWindows,
  VARA_KEYS,
  type MuhuratResult,
  type MuhuratWindow,
} from '@astro-guru/astrology-engine';
import {
  AVOIDABLE_PERIODS,
  CHOGHADIYA_FILTERS,
  DEFAULT_MUHURAT_FORM,
  MUHURAT_DAY_CHOICES,
  MUHURAT_MIN_DURATIONS,
  muhuratFormToCriteria,
  searchMuhurat,
  toggled,
  type ChoghadiyaFilter,
  type MuhuratForm,
  type Place,
} from '@astro-guru/domain';
import { formatDuration } from '@astro-guru/i18n';
import { isSupportedDate } from '@/lib/dates';
import { useDateFormatter, useDayRangeFormatter, useLocale, useT } from '@/lib/i18n';
import { useAppStore } from '@/lib/store';
import { useNow } from '@/lib/useNow';
import { PlacePicker } from './PlacePicker';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PAGE = 20;

const placeKey = (p: Place) => `${p.latitude},${p.longitude},${p.timeZone}`;

interface Run {
  id: number;
  result: MuhuratResult;
  key: string;
  days: number;
}

export function MuhuratView() {
  const t = useT();
  const hydrated = useAppStore((s) => s.hydrated);
  const place = useAppStore((s) => s.preferences.place);
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const setPreferences = useAppStore((s) => s.actions.setPreferences);
  const nowMs = useNow();
  const [form, setForm] = useState<MuhuratForm>(DEFAULT_MUHURAT_FORM);
  const [run, setRun] = useState<Run | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  if (!hydrated) return <div className="card skeleton" aria-busy="true">{t('common.loading')}</div>;
  if (!place) {
    return (
      <section className="card" aria-labelledby="choose-place">
        <h1 id="choose-place">{t('ui.choosePlaceTitle')}</h1>
        <p className="lede">{t('ui.choosePlaceLede')}</p>
        <PlacePicker autoFocus onSelect={(pl) => setPreferences({ place: pl })} />
      </section>
    );
  }

  const today = nowMs !== null ? localDateOf(nowMs, place.timeZone) : null;
  const startDate = form.startDate ?? today;
  const update = (patch: Partial<MuhuratForm>) => setForm((f) => ({ ...f, ...patch }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!place || !startDate) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setProgress({ done: 0, total: form.days });
    try {
      const result = await searchMuhurat(
        { startDate, days: form.days, location: place, timeZone: place.timeZone, criteria: muhuratFormToCriteria(form), options: { riseSet } },
        { signal: controller.signal, onProgress: (done, total) => setProgress({ done, total }) },
      );
      setRun((prev) => ({ id: (prev?.id ?? 0) + 1, result, key: placeKey(place), days: form.days }));
    } catch (err) {
      if (!controller.signal.aborted) setError(`${t('common.error')}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (abortRef.current === controller) setProgress(null);
    }
  }

  const current = run && run.key === placeKey(place) ? run : null;
  const statusText = progress
    ? t('muhurat.searching', progress)
    : current
      ? t('muhurat.resultCount', { count: current.result.windows.length, days: current.days })
      : '';

  return (
    <div className="stack">
      <div>
        <h1>{t('muhurat.title')}</h1>
        <p className="lede">
          {place.name}
          {place.region ? `, ${place.region}` : ''} · <Link href="/settings#place">{t('ui.changePlace')}</Link>
        </p>
        <p>{t('muhurat.lede')}</p>
      </div>

      <section className="card" aria-labelledby="muhurat-form-title">
        <h2 id="muhurat-form-title">{t('muhurat.formHeading')}</h2>
        <form className="stack" onSubmit={onSubmit}>
          <div className="fields">
            <div className="field">
              <label htmlFor="mu-start">{t('muhurat.startDate')}</label>
              <input
                id="mu-start"
                type="date"
                min="1900-01-01"
                max="2100-12-31"
                value={startDate ?? ''}
                onChange={(e) => isSupportedDate(e.target.value) && update({ startDate: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="mu-days">{t('muhurat.days')}</label>
              <select id="mu-days" value={form.days} onChange={(e) => update({ days: Number(e.target.value) })}>
                {MUHURAT_DAY_CHOICES.map((n) => (
                  <option key={n} value={n}>
                    {t('ui.dayCount', { count: n })}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <fieldset>
            <legend>{t('muhurat.timeOfDay')}</legend>
            <label className="check">
              <input type="radio" name="mu-time" checked={form.timeMode === 'any'} onChange={() => update({ timeMode: 'any' })} />
              {t('muhurat.anyTime')}
            </label>
            <label className="check">
              <input type="radio" name="mu-time" checked={form.timeMode === 'between'} onChange={() => update({ timeMode: 'between' })} />
              {t('muhurat.between')}
            </label>
            {form.timeMode === 'between' && (
              <div className="fields">
                <div className="field">
                  <label htmlFor="mu-from">{t('muhurat.from')}</label>
                  <input id="mu-from" type="time" value={form.from} onChange={(e) => TIME_RE.test(e.target.value) && update({ from: e.target.value })} aria-describedby="mu-time-hint" />
                </div>
                <div className="field">
                  <label htmlFor="mu-to">{t('muhurat.to')}</label>
                  <input id="mu-to" type="time" value={form.to} onChange={(e) => TIME_RE.test(e.target.value) && update({ to: e.target.value })} aria-describedby="mu-time-hint" />
                </div>
                <p id="mu-time-hint" className="field__hint">
                  {t('muhurat.timeHint')}
                </p>
              </div>
            )}
          </fieldset>

          <fieldset>
            <legend>{t('muhurat.avoid')}</legend>
            {AVOIDABLE_PERIODS.map((k) => (
              <label key={k} className="check">
                <input type="checkbox" checked={form.avoid.includes(k)} onChange={(e) => update({ avoid: toggled(form.avoid, k, e.target.checked) })} />
                {t(`period.${k}`)}
              </label>
            ))}
          </fieldset>

          <fieldset>
            <legend>{t('muhurat.choghadiyaLegend')}</legend>
            {(Object.keys(CHOGHADIYA_FILTERS) as ChoghadiyaFilter[]).map((k) => (
              <label key={k} className="check">
                <input type="radio" name="mu-choghadiya" checked={form.choghadiya === k} onChange={() => update({ choghadiya: k })} />
                {t(`muhurat.choghadiyaFilter.${k}`)}
              </label>
            ))}
          </fieldset>

          <label className="check">
            <input type="checkbox" checked={form.skipRikta} onChange={(e) => update({ skipRikta: e.target.checked })} />
            {t('muhurat.skipRikta')}
          </label>

          <details className="disclosure">
            <summary>{t('muhurat.moreFilters')}</summary>
            <div className="stack">
              <fieldset>
                <legend>{t('muhurat.prefer')}</legend>
                {PREFERRABLE_PERIODS.map((k) => (
                  <label key={k} className="check">
                    <input type="checkbox" checked={form.prefer.includes(k)} onChange={(e) => update({ prefer: toggled(form.prefer, k, e.target.checked) })} />
                    {t(`period.${k}`)}
                  </label>
                ))}
              </fieldset>
              <div className="field">
                <label htmlFor="mu-min">{t('muhurat.minDuration')}</label>
                <select id="mu-min" value={form.minDuration} onChange={(e) => update({ minDuration: Number(e.target.value) })}>
                  {MUHURAT_MIN_DURATIONS.map((n) => (
                    <option key={n} value={n}>
                      {t('muhurat.minutes', { count: n })}
                    </option>
                  ))}
                </select>
              </div>
              <fieldset>
                <legend>{t('muhurat.skipWeekdays')}</legend>
                <div className="check-grid">
                  {VARA_KEYS.map((k) => (
                    <label key={k} className="check">
                      <input type="checkbox" checked={form.skipWeekdays.includes(k)} onChange={(e) => update({ skipWeekdays: toggled(form.skipWeekdays, k, e.target.checked) })} />
                      {t(`vara.${k}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend>{t('muhurat.avoidNakshatras')}</legend>
                <div className="check-grid">
                  {NAKSHATRA_KEYS.map((k) => (
                    <label key={k} className="check">
                      <input
                        type="checkbox"
                        checked={form.avoidNakshatras.includes(k)}
                        onChange={(e) => update({ avoidNakshatras: toggled(form.avoidNakshatras, k, e.target.checked) })}
                      />
                      {t(`nakshatra.${k}`)}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          </details>

          <div className="row">
            <button type="submit" className="button button--primary" disabled={progress !== null || !startDate}>
              {t('muhurat.search')}
            </button>
            {progress && <progress max={progress.total} value={progress.done} aria-label={statusText} />}
          </div>
          <p role="status">{statusText}</p>
          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}
        </form>
      </section>

      {current && <MuhuratResults key={current.id} run={current} place={place} />}

      <p className="muted">{t('muhurat.activityNote')}</p>
    </div>
  );
}

function MuhuratResults({ run, place }: { run: Run; place: Place }) {
  const t = useT();
  const headingRef = useRef<HTMLHeadingElement>(null);
  // A new search mounts this component: bring the results into view (the form is long on phones).
  useEffect(() => {
    headingRef.current?.scrollIntoView({ block: 'start' });
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  const formatDate = useDateFormatter();
  const [order, setOrder] = useState<'date' | 'score'>('date');
  const [shown, setShown] = useState(PAGE);
  const { result } = run;
  const ordered = order === 'score' ? rankWindows(result.windows) : result.windows;
  // Polar days that could not be searched, one notice per reason (excluded weekdays are the person's own choice).
  const skipped = MUHURAT_SKIP_REASONS.filter((r) => r !== 'weekday-excluded')
    .map((reason) => ({ reason, dates: result.skippedDays.filter((d) => d.reason === reason).map((d) => d.date) }))
    .filter((s) => s.dates.length > 0);
  const method = result.method.panchang;

  return (
    <section className="stack" aria-labelledby="muhurat-results-title">
      <div className="spread">
        <h2 id="muhurat-results-title" ref={headingRef} tabIndex={-1}>
          {t('muhurat.resultsHeading')}
        </h2>
        {result.windows.length > 1 && (
          <div className="field field--inline">
            <label htmlFor="mu-order">{t('muhurat.order')}</label>
            <select id="mu-order" value={order} onChange={(e) => setOrder(e.target.value as 'date' | 'score')}>
              <option value="date">{t('muhurat.orderDate')}</option>
              <option value="score">{t('muhurat.orderScore')}</option>
            </select>
          </div>
        )}
      </div>
      <p className="muted">{t('muhurat.scoreHelp')}</p>
      {skipped.map(({ reason, dates }) => (
        <p key={reason} className="notice">
          {t(`muhurat.skipped.${reason}`, {
            dates:
              dates.length <= 3
                ? dates.map((d) => formatDate(d, 'medium')).join(', ')
                : t('common.range', { start: formatDate(dates[0]!, 'medium'), end: formatDate(dates.at(-1)!, 'medium') }),
          })}
        </p>
      ))}
      {result.windows.length === 0 ? (
        <p className="notice">{t('muhurat.noResults')}</p>
      ) : (
        <ol className="plain-list stack">
          {ordered.slice(0, shown).map((w) => (
            <WindowItem key={w.start} w={w} timeZone={place.timeZone} />
          ))}
        </ol>
      )}
      {shown < ordered.length && (
        <button type="button" className="button" onClick={() => setShown(shown + PAGE)}>
          {t('muhurat.showMore')}
        </button>
      )}
      <section className="card">
        <details>
          <summary>{t('common.showMethod')}</summary>
          <ul>
            {result.method.rules.map((r) => (
              <li key={r}>{t(`muhurat.rule.${r}`)}</li>
            ))}
            {method && <li>{t('method.ayanamsa', { system: 'Lahiri', value: method.ayanamsa.dms })}</li>}
            {method && <li>{t(method.riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter')}</li>}
            <li>{t('method.verified')}</li>
          </ul>
          <p className="muted">
            {place.latitude.toFixed(4)}°, {place.longitude.toFixed(4)}° · {place.timeZone}
          </p>
        </details>
      </section>
    </section>
  );
}

/** Distinct consecutive values, e.g. a tithi that changes inside a window. */
function sequence<T>(items: T[], same: (a: T, b: T) => boolean): T[] {
  return items.filter((x, i) => i === 0 || !same(x, items[i - 1]!));
}

function WindowItem({ w, timeZone }: { w: MuhuratWindow; timeZone: string }) {
  const t = useT();
  const locale = useLocale();
  const formatDate = useDateFormatter();
  const fmtRange = useDayRangeFormatter(timeZone);
  const tithis = sequence(
    w.segments.map((s) => s.tithi),
    (a, b) => a.number === b.number,
  )
    .map((x) => `${t(`paksha.${x.paksha}`)} ${t(`tithi.${x.key}`)}`)
    .join(' → ');
  const nakshatras = sequence(
    w.segments.map((s) => s.nakshatra),
    (a, b) => a === b,
  )
    .map((k) => t(`nakshatra.${k}`))
    .join(' → ');

  return (
    <li className="card stack muhurat-window">
      <div className="spread">
        <h3>
          {formatDate(w.date, 'medium')} · {fmtRange(w.start, w.end, w.date)}
        </h3>
        <span className={`badge ${w.bestScore > 0 ? 'badge--auspicious' : 'badge--neutral'}`}>{t('muhurat.score', { score: w.bestScore })}</span>
      </div>
      <p className="muted">
        {formatDuration(w.durationMinutes, locale)} · {t('term.tithi')}: {tithis} · {t('term.nakshatra')}: {nakshatras}
      </p>
      <ul className="span-list" aria-label={t('muhurat.parts')}>
          {w.segments.map((s) => {
            const periods = s.factors.filter((f) => f.kind === 'period').map((f) => t(`period.${f.key}`));
            return (
              <li key={s.start}>
                <span className="span-time">{fmtRange(s.start, s.end, w.date)}</span>
                {' · '}
                {s.choghadiya ? `${t(`choghadiya.${s.choghadiya.key}`)} ${t('term.choghadiya')} (${t(`quality.${s.choghadiya.quality}`)})` : null}
                {periods.length > 0 && ` · ${periods.join(', ')}`}
                {' · '}
                {t('muhurat.score', { score: s.score })}
              </li>
            );
          })}
      </ul>
    </li>
  );
}
