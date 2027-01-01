'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { addDays, computeMonthSummaries, computePanchang, localDateOf, weekdayOf, type DaySummary, type Panchang, type RiseSetConvention, type TithiKey } from '@astro-guru/astrology-engine';
import { buildIcs, NOTIFIABLE_PERIODS, pakshaDayNumber, panchangToEvents, type Place } from '@astro-guru/domain';
import { INTL_TAGS } from '@astro-guru/i18n';
import { useAppStore } from '@/lib/store';
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useNow } from '@/lib/useNow';
import { Icon, MoonGlyph, type MoonKind } from './icons';
import { PlacePicker } from './PlacePicker';
import { Button, Card, ChipCheckbox, ChipGroup, ChoosePlace, ListRow, PageHeader, PageSkeleton, PlaceEyebrow, Section } from './ui';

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

  if (!hydrated) return <PageSkeleton kind="calendar" />;
  if (!place) {
    return (
      <ChoosePlace>
        <PlacePicker autoFocus onSelect={(pl) => setPreferences({ place: pl })} />
      </ChoosePlace>
    );
  }
  if (!ym || !month) return <PageSkeleton kind="calendar" />;

  const title = new Intl.DateTimeFormat(intlTag, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(month.y, month.m - 1, 1));
  const lunarName = (l: { key: string; adhika: boolean }) => (l.adhika ? `${t('term.adhika')} ${t(`month.${l.key}`)}` : t(`month.${l.key}`));
  const [l0, l1] = month.lunar;
  const lunarText = l0.key === l1.key && l0.adhika === l1.adhika ? lunarName(l0) : t('common.range', { start: lunarName(l0), end: lunarName(l1) });

  // Laid out by date, so a date the zone's clock skipped (Pacific/Apia 2011-12-30) stays an empty cell.
  const firstDate = `${month.y}-${String(month.m).padStart(2, '0')}-01`;
  const byDate = new Map(month.days.map((d) => [d.date, d]));
  const weeks: Array<Array<DaySummary | null>> = [];
  let week: Array<DaySummary | null> = Array.from({ length: weekdayOf(firstDate) }, () => null);
  for (let date = firstDate; date.slice(0, 7) === firstDate.slice(0, 7); date = addDays(date, 1)) {
    week.push(byDate.get(date) ?? null);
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

  const observances = month.days.flatMap((d) => {
    const x = d.tithis.find((tt) => MARKED.has(tt.key));
    return x ? [{ date: d.date, key: x.key as MoonKind, text: tithiText(d) }] : [];
  });

  return (
    <>
      <PageHeader
        titleId="month-title"
        title={title}
        eyebrow={<PlaceEyebrow name={place.name} region={place.region} />}
        lede={`${lunarText} (${t(`term.${monthSystem}`)})`}
        actions={
          <nav aria-label={t('ui.monthNavigation')} className="month-nav">
            <Button className="month-nav__step" onClick={() => go(shiftMonth(ym, -1))}>
              <Icon name="chevronLeft" />
              <span className="month-nav__label">{t('ui.previousMonth')}</span>
            </Button>
            {today && today.slice(0, 7) !== ym && <Button onClick={() => go(today.slice(0, 7))}>{t('ui.thisMonth')}</Button>}
            <Button className="month-nav__step" onClick={() => go(shiftMonth(ym, 1))}>
              <span className="month-nav__label">{t('ui.nextMonth')}</span>
              <Icon name="chevronRight" />
            </Button>
          </nav>
        }
      />
      <div className="calendar-grid">
        <p className="muted t-body-sm">
          {t('ui.calendarLede')} {t('ui.markers')}
        </p>
        <Card padding="flush" className="month-card">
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
                    if (!d) return <td key={j} className="month__empty" />;
                    const isToday = d.date === today;
                    const marker = d.tithis.find((x) => MARKED.has(x.key));
                    return (
                      <td key={d.date} className={isToday ? 'month__today' : undefined}>
                        {/* The link's name comes from its content (WCAG 2.5.3 label in name):
                            a hidden full date and the tithi. Everything else is decorative. */}
                        <Link className="month__cell" href={`/?date=${d.date}`} aria-current={isToday ? 'date' : undefined}>
                          <span className="month__day" aria-hidden="true">
                            {Number(d.date.slice(8))}
                          </span>
                          <span className="month__paksha-day" aria-hidden="true">
                            {pakshaDayNumber(d.tithis[0]!.number)}
                          </span>
                          <span className="visually-hidden">{formatDate(d.date)}: </span>
                          <span className="month__tithi">{tithiText(d)}</span>
                          {marker && (
                            // Visual highlight only: the tithi text above already names it.
                            <span className="month__marker" aria-hidden="true">
                              <MoonGlyph kind={marker.key as MoonKind} size={10} />
                              <span className="month__marker-label">{t(`tithi.${marker.key}`)}</span>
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
        </Card>
      </div>

      {observances.length > 0 && (
        <Section id="observances" title={t('ui.observanceDays')}>
          <Card padding="flush">
            <ul className="row-list">
              {observances.map((o) => (
                <li key={o.date}>
                  <ListRow href={`/?date=${o.date}`} leading={<MoonGlyph kind={o.key} size={12} />} title={o.text} description={formatDate(o.date)} />
                </li>
              ))}
            </ul>
          </Card>
          <p className="muted t-body-sm section__after">{t('disclaimer.observance')}</p>
        </Section>
      )}
      <CalendarExport startDate={`${ym}-01`} />
    </>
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
    <Section id="export" title={t('ui.exportTitle')} description={t('ui.exportLede')}>
      <Card>
        <form className="form-groups" onSubmit={onSubmit}>
          <div className="field export__days">
            <label htmlFor="export-days">{t('ui.exportDays')}</label>
            <select id="export-days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              {EXPORT_DAYS.map((n) => (
                <option key={n} value={n}>
                  {t('ui.dayCount', { count: n })}
                </option>
              ))}
            </select>
          </div>
          <div className="export__groups">
            <ChipGroup legend={t('ui.exportTithis')}>
              {EXPORT_TITHIS.map((k) => (
                <ChipCheckbox key={k} label={t(`tithi.${k}`)} checked={tithis.includes(k)} onChange={(on) => toggle(tithis, setTithis, k, on)} />
              ))}
            </ChipGroup>
            <ChipGroup legend={t('ui.exportPeriods')}>
              {NOTIFIABLE_PERIODS.map((k) => (
                <ChipCheckbox key={k} label={t(`period.${k}`)} checked={periods.includes(k)} onChange={(on) => toggle(periods, setPeriods, k, on)} />
              ))}
            </ChipGroup>
          </div>
          <div className="export__submit">
            <Button type="submit" variant="primary" className="export__button" disabled={progress !== null}>
              {t('ui.exportButton')}
            </Button>
            {progress !== null && (
              <progress className="progress" max={days} value={progress} aria-label={t('ui.exportProgress', { done: progress, total: days })} />
            )}
            <p role="status" className={status?.kind === 'error' ? 'error-text t-body-sm' : 't-body-sm'}>
              {status?.text}
            </p>
          </div>
        </form>
      </Card>
    </Section>
  );
}
