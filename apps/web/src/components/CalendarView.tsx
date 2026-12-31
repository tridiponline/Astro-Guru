'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { addDays, computeMonthSummaries, computePanchang, localDateOf, weekdayOf, type DaySummary, type Panchang, type RiseSetConvention, type TithiKey } from '@astro-guru/astrology-engine';
import { buildIcs, NOTIFIABLE_PERIODS, panchangToEvents, type Place } from '@astro-guru/domain';
import { INTL_TAGS } from '@astro-guru/i18n';
import { useAppStore } from '@/lib/store';
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useNow } from '@/lib/useNow';
import { PlacePicker } from './PlacePicker';

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const MARKED: ReadonlySet<TithiKey> = new Set(['ekadashi', 'purnima', 'amavasya']);
const EXPORT_TITHIS: TithiKey[] = ['ekadashi', 'purnima', 'amavasya', 'chaturthi', 'ashtami'];
const EXPORT_DAYS = [31, 90, 365] as const;

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/** The requested YYYY-MM if valid and in range (1900–2100), else the current month. */
function resolveMonth(requested: string | null, today: string | null): string | null {
  if (requested && MONTH_RE.test(requested) && requested >= '1900-01' && requested <= '2100-12') return requested;
  return today ? today.slice(0, 7) : null;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'place';
}

/** Day summaries for a month plus the lunar months at its first and last day. */
function useMonthData(place: Place | null, ym: string | null, riseSet: RiseSetConvention, monthSystem: 'amanta' | 'purnimanta') {
  return useMemo(() => {
    if (!place || !ym) return null;
    const [y, m] = ym.split('-').map(Number) as [number, number];
    const days = computeMonthSummaries(y, m, place, place.timeZone, riseSet);
    const first = computePanchang({ date: days[0]!.date, location: place, timeZone: place.timeZone, options: { riseSet } });
    const last = computePanchang({ date: days.at(-1)!.date, location: place, timeZone: place.timeZone, options: { riseSet } });
    return { y, m, days, lunar: [first.lunarMonth[monthSystem], last.lunarMonth[monthSystem]] as const };
  }, [place, ym, riseSet, monthSystem]);
}

export function CalendarView() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const hydrated = useAppStore((s) => s.hydrated);
  const place = useAppStore((s) => s.preferences.place);
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const monthSystem = useAppStore((s) => s.preferences.lunarMonthSystem);
  const setPreferences = useAppStore((s) => s.actions.setPreferences);
  const formatDate = useDateFormatter();
  const nowMs = useNow();

  const today = place && nowMs !== null ? localDateOf(nowMs, place.timeZone) : null;
  const ym = resolveMonth(params.get('month'), today);

  const month = useMonthData(place, ym, riseSet, monthSystem);

  const intlTag = INTL_TAGS[locale];
  const weekdays = useMemo(
    () =>
      Array.from({ length: 7 }, (_, i) => {
        const d = Date.UTC(2023, 0, 1 + i); // 2023-01-01 was a Sunday
        return {
          short: new Intl.DateTimeFormat(intlTag, { weekday: 'short', timeZone: 'UTC' }).format(d),
          long: new Intl.DateTimeFormat(intlTag, { weekday: 'long', timeZone: 'UTC' }).format(d),
        };
      }),
    [intlTag],
  );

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
  if (!ym || !month) return <div className="card skeleton" aria-busy="true">{t('common.loading')}</div>;

  const title = new Intl.DateTimeFormat(intlTag, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(month.y, month.m - 1, 1));
  const lunarName = (l: { key: string; adhika: boolean }) => (l.adhika ? `${t('term.adhika')} ${t(`month.${l.key}`)}` : t(`month.${l.key}`));
  const [l0, l1] = month.lunar;
  const lunarText = l0.key === l1.key && l0.adhika === l1.adhika ? lunarName(l0) : t('common.range', { start: lunarName(l0), end: lunarName(l1) });

  const weeks: Array<Array<DaySummary | null>> = [];
  let week: Array<DaySummary | null> = Array.from({ length: weekdayOf(month.days[0]!.date) }, () => null);
  for (const d of month.days) {
    week.push(d);
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  if (week.length) weeks.push([...week, ...Array.from({ length: 7 - week.length }, () => null)]);

  const go = (target: string) => router.replace(`/calendar?month=${target}`, { scroll: false });
  // Kshaya days list two tithis; name the paksha once when both share it.
  const tithiText = (d: DaySummary) =>
    d.tithis
      .map((x, i) => (i > 0 && x.paksha === d.tithis[i - 1]!.paksha ? t(`tithi.${x.key}`) : `${t(`paksha.${x.paksha}`)} ${t(`tithi.${x.key}`)}`))
      .join(', ');

  return (
    <div className="stack">
      <div className="spread">
        <div>
          <h1 id="month-title">{title}</h1>
          <p className="lede">
            {lunarText} ({t(`term.${monthSystem}`)}) · {place.name}
            {place.region ? `, ${place.region}` : ''} · <Link href="/settings#place">{t('ui.changePlace')}</Link>
          </p>
        </div>
        <nav aria-label={t('ui.monthNavigation')} className="row">
          <button type="button" className="button" onClick={() => go(shiftMonth(ym, -1))}>
            <span aria-hidden="true">‹</span> {t('ui.previousMonth')}
          </button>
          {today && today.slice(0, 7) !== ym && (
            <button type="button" className="button" onClick={() => go(today.slice(0, 7))}>
              {t('ui.thisMonth')}
            </button>
          )}
          <button type="button" className="button" onClick={() => go(shiftMonth(ym, 1))}>
            {t('ui.nextMonth')} <span aria-hidden="true">›</span>
          </button>
        </nav>
      </div>
      <p className="muted">
        {t('ui.calendarLede')} {t('ui.markers')}
      </p>
      <div className="table-wrap">
        <table className="month" aria-labelledby="month-title">
          <thead>
            <tr>
              {weekdays.map((w) => (
                <th key={w.long} scope="col">
                  <abbr title={w.long}>{w.short}</abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((wk, i) => (
              <tr key={i}>
                {wk.map((d, j) => {
                  if (!d) return <td key={j} />;
                  const isToday = d.date === today;
                  const marker = d.tithis.find((x) => MARKED.has(x.key));
                  return (
                    <td key={d.date} className={isToday ? 'month__today' : undefined}>
                      {/* The link's name comes from its content (WCAG 2.5.3 label in name):
                          a hidden full date and the tithi. */}
                      <Link className="month__cell" href={`/?date=${d.date}`} aria-current={isToday ? 'date' : undefined}>
                        <span className="month__day" aria-hidden="true">
                          {Number(d.date.slice(8))}
                        </span>
                        <span className="visually-hidden">{formatDate(d.date)}: </span>
                        <span className="month__tithi">{tithiText(d)}</span>
                        {marker && (
                          // Visual highlight only: the tithi text above already names it.
                          <span className="month__marker" aria-hidden="true">
                            ● {t(`tithi.${marker.key}`)}
                          </span>
                        )}
                      </Link>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted">{t('disclaimer.observance')}</p>
      <CalendarExport startDate={`${ym}-01`} />
    </div>
  );
}

function CalendarExport({ startDate }: { startDate: string }) {
  const t = useT();
  const place = useAppStore((s) => s.preferences.place)!;
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const [days, setDays] = useState<number>(EXPORT_DAYS[0]);
  const [periods, setPeriods] = useState<string[]>([]);
  const [tithis, setTithis] = useState<string[]>(['ekadashi', 'purnima', 'amavasya']);
  const [progress, setProgress] = useState<number | null>(null);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const toggle = (list: string[], set: (v: string[]) => void, key: string, on: boolean) =>
    set(on ? [...list, key] : list.filter((k) => k !== key));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setStatus(null);
    if (periods.length === 0 && tithis.length === 0) {
      setStatus({ kind: 'error', text: t('ui.exportEmpty') });
      return;
    }
    try {
      const out: Panchang[] = [];
      setProgress(0);
      for (let i = 0; i < days; i++) {
        out.push(computePanchang({ date: addDays(startDate, i), location: place, timeZone: place.timeZone, options: { riseSet } }));
        // Yield every few days so the page stays responsive on long exports.
        if (i % 10 === 9) {
          setProgress(i + 1);
          await new Promise((r) => setTimeout(r, 0));
        }
      }
      const events = panchangToEvents(out, {
        periods: periods as (typeof NOTIFIABLE_PERIODS)[number][],
        tithis: tithis as TithiKey[],
        label: (key) => t(key),
        placeName: place.name,
        footer: `${t('disclaimer.observance')}\n${t('app.name')}`,
      });
      const ics = buildIcs(events, { calendarName: `${t('app.name')} · ${place.name}` });
      const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `astro-guru-${slug(place.name)}-${startDate}.ics`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus({ kind: 'ok', text: t('ui.exportDone', { count: events.length }) });
    } catch (err) {
      setStatus({ kind: 'error', text: `${t('common.error')}: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setProgress(null);
    }
  }

  return (
    <section className="card" aria-labelledby="export-title">
      <h2 id="export-title">{t('ui.exportTitle')}</h2>
      <p className="muted">{t('ui.exportLede')}</p>
      <form className="stack" onSubmit={onSubmit}>
        <div className="field">
          <label htmlFor="export-days">{t('ui.exportDays')}</label>
          <select id="export-days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {EXPORT_DAYS.map((n) => (
              <option key={n} value={n}>
                {t('ui.dayCount', { count: n })}
              </option>
            ))}
          </select>
        </div>
        <fieldset>
          <legend>{t('ui.exportTithis')}</legend>
          {EXPORT_TITHIS.map((k) => (
            <label key={k} className="check">
              <input type="checkbox" checked={tithis.includes(k)} onChange={(e) => toggle(tithis, setTithis, k, e.target.checked)} />
              {t(`tithi.${k}`)}
            </label>
          ))}
        </fieldset>
        <fieldset>
          <legend>{t('ui.exportPeriods')}</legend>
          {NOTIFIABLE_PERIODS.map((k) => (
            <label key={k} className="check">
              <input type="checkbox" checked={periods.includes(k)} onChange={(e) => toggle(periods, setPeriods, k, e.target.checked)} />
              {t(`period.${k}`)}
            </label>
          ))}
        </fieldset>
        <div className="row">
          <button type="submit" className="button button--primary" disabled={progress !== null}>
            {t('ui.exportButton')}
          </button>
          {progress !== null && (
            <progress max={days} value={progress} aria-label={t('ui.exportProgress', { done: progress, total: days })} />
          )}
        </div>
        <p role="status" className={status?.kind === 'error' ? 'error-text' : undefined}>
          {status?.text}
        </p>
      </form>
    </section>
  );
}
