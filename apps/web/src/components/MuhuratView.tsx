'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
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
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useAppStore } from '@/lib/store';
import { useNow } from '@/lib/useNow';
import { PlacePicker } from './PlacePicker';
import {
  Button,
  Card,
  ChipCheckbox,
  ChipGroup,
  ChoiceList,
  ChoosePlace,
  EmptyState,
  MethodPanel,
  Notice,
  PageHeader,
  PageSkeleton,
  PlaceEyebrow,
  ScoreBadge,
  SectionDisclosure,
  SegmentedControl,
  TimeRange,
} from './ui';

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

  if (!hydrated) return <PageSkeleton />;
  if (!place) {
    return (
      <ChoosePlace>
        <PlacePicker autoFocus onSelect={(pl) => setPreferences({ place: pl })} />
      </ChoosePlace>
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
    <>
      <PageHeader title={t('muhurat.title')} eyebrow={<PlaceEyebrow name={place.name} region={place.region} />} lede={t('muhurat.lede')} />

      <div className="muhurat-layout">
        <Card as="section" className="muhurat-form" aria-labelledby="muhurat-form-title">
          <h2 id="muhurat-form-title">{t('muhurat.formHeading')}</h2>
          <form className="form-groups" onSubmit={onSubmit}>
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

            <div>
              <SegmentedControl
                legend={t('muhurat.timeOfDay')}
                name="mu-time"
                value={form.timeMode}
                options={[
                  { value: 'any', label: t('muhurat.anyTime') },
                  { value: 'between', label: t('muhurat.between') },
                ]}
                onChange={(v) => update({ timeMode: v })}
              />
              {form.timeMode === 'between' && (
                <div className="fields muhurat-form__times">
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
            </div>

            <ChipGroup legend={t('muhurat.avoid')}>
              {AVOIDABLE_PERIODS.map((k) => (
                <ChipCheckbox key={k} label={t(`period.${k}`)} checked={form.avoid.includes(k)} onChange={(on) => update({ avoid: toggled(form.avoid, k, on) })} />
              ))}
            </ChipGroup>

            <ChoiceList
              label={t('muhurat.choghadiyaLegend')}
              name="mu-choghadiya"
              value={form.choghadiya}
              options={(Object.keys(CHOGHADIYA_FILTERS) as ChoghadiyaFilter[]).map((k) => ({ value: k, label: t(`muhurat.choghadiyaFilter.${k}`) }))}
              onChange={(v) => update({ choghadiya: v })}
            />

            <label className="check">
              <input type="checkbox" checked={form.skipRikta} onChange={(e) => update({ skipRikta: e.target.checked })} />
              {t('muhurat.skipRikta')}
            </label>

            <SectionDisclosure title={t('muhurat.moreFilters')} className="muhurat-form__more">
              <div className="form-groups">
                <ChipGroup legend={t('muhurat.prefer')}>
                  {PREFERRABLE_PERIODS.map((k) => (
                    <ChipCheckbox key={k} label={t(`period.${k}`)} checked={form.prefer.includes(k)} onChange={(on) => update({ prefer: toggled(form.prefer, k, on) })} />
                  ))}
                </ChipGroup>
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
                <ChipGroup legend={t('muhurat.skipWeekdays')}>
                  {VARA_KEYS.map((k) => (
                    <ChipCheckbox
                      key={k}
                      label={t(`vara.${k}`)}
                      checked={form.skipWeekdays.includes(k)}
                      onChange={(on) => update({ skipWeekdays: toggled(form.skipWeekdays, k, on) })}
                    />
                  ))}
                </ChipGroup>
                <ChipGroup legend={t('muhurat.avoidNakshatras')}>
                  {NAKSHATRA_KEYS.map((k) => (
                    <ChipCheckbox
                      key={k}
                      label={t(`nakshatra.${k}`)}
                      checked={form.avoidNakshatras.includes(k)}
                      onChange={(on) => update({ avoidNakshatras: toggled(form.avoidNakshatras, k, on) })}
                    />
                  ))}
                </ChipGroup>
              </div>
            </SectionDisclosure>

            <div className="muhurat-form__submit">
              <Button type="submit" variant="primary" className="button--block" disabled={progress !== null || !startDate}>
                {t('muhurat.search')}
              </Button>
              {progress && <progress className="progress" max={progress.total} value={progress.done} aria-label={statusText} />}
              <p role="status" className="muhurat-form__status t-body-sm">
                {statusText}
              </p>
              {error && <Notice tone="error">{error}</Notice>}
            </div>
          </form>
        </Card>

        <div className="muhurat-results">
          {current ? (
            <MuhuratResults key={current.id} run={current} place={place} />
          ) : (
            <EmptyState icon="muhurat" title={t('muhurat.emptyTitle')} body={t('muhurat.emptyBody', { button: t('muhurat.search') })} />
          )}
          <p className="muted t-body-sm">{t('muhurat.activityNote')}</p>
        </div>
      </div>
    </>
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
  // Days that could not be searched (polar days, a date the clock skipped), one notice per reason; excluded weekdays are the person's own choice.
  const skipped = MUHURAT_SKIP_REASONS.filter((r) => r !== 'weekday-excluded')
    .map((reason) => ({ reason, dates: result.skippedDays.filter((d) => d.reason === reason).map((d) => d.date) }))
    .filter((s) => s.dates.length > 0);
  const method = result.method.panchang;

  return (
    <section className="muhurat-results__list" aria-labelledby="muhurat-results-title">
      <div className="muhurat-results__head">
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
      <p className="muted t-body-sm">{t('muhurat.scoreHelp')}</p>
      {skipped.map(({ reason, dates }) => (
        <Notice key={reason} tone="attention">
          {t(`muhurat.skipped.${reason}`, {
            dates:
              dates.length <= 3
                ? dates.map((d) => formatDate(d, 'medium')).join(', ')
                : t('common.range', { start: formatDate(dates[0]!, 'medium'), end: formatDate(dates.at(-1)!, 'medium') }),
          })}
        </Notice>
      ))}
      {result.windows.length === 0 ? (
        <Notice>{t('muhurat.noResults')}</Notice>
      ) : (
        <ol className="plain-list muhurat-windows">
          {ordered.slice(0, shown).map((w) => (
            <WindowItem key={w.start} w={w} timeZone={place.timeZone} />
          ))}
        </ol>
      )}
      {shown < ordered.length && (
        <Button onClick={() => setShown(shown + PAGE)} className="muhurat-results__more">
          {t('muhurat.showMore')}
        </Button>
      )}
      <MethodPanel
        summary={t('method.summary', { system: 'Lahiri', zone: place.timeZone })}
        lines={[
          ...result.method.rules.map((r) => t(`muhurat.rule.${r}`)),
          ...(method
            ? [t('method.ayanamsa', { system: 'Lahiri', value: method.ayanamsa.dms }), t(method.riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter')]
            : []),
          t('method.verified'),
        ]}
        coords={`${place.latitude.toFixed(4)}°, ${place.longitude.toFixed(4)}° · ${place.timeZone}`}
      />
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
    <li className="card muhurat-window">
      <div className="muhurat-window__head">
        <h3 className="muhurat-window__title">
          <span className="muhurat-window__date t-eyebrow">{formatDate(w.date, 'medium')}</span>
          <span className="visually-hidden"> · </span>
          <TimeRange className="muhurat-window__time t-data-lg" start={w.start} end={w.end} referenceDate={w.date} timeZone={timeZone} />
        </h3>
        <ScoreBadge score={w.bestScore} />
      </div>
      <p className="muhurat-window__meta t-body-sm">
        {formatDuration(w.durationMinutes, locale)} · {t('term.tithi')}: {tithis} · {t('term.nakshatra')}: {nakshatras}
      </p>
      <ul className="muhurat-window__parts" aria-label={t('muhurat.parts')}>
        {w.segments.map((s) => {
          const periods = s.factors.filter((f) => f.kind === 'period').map((f) => t(`period.${f.key}`));
          return (
            <li key={s.start}>
              <TimeRange className="t-data" start={s.start} end={s.end} referenceDate={w.date} timeZone={timeZone} />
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
