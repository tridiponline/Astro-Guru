'use client';

import { useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { addDays, computePanchang, localDateOf, type Panchang } from '@astro-guru/astrology-engine';
import { isSupportedDate } from '@/lib/dates';
import { useActions, useAppStore } from '@/lib/store';
import { useDateFormatter, useT } from '@/lib/i18n';
import { useNow } from '@/lib/useNow';
import { PanchangView } from './PanchangView';
import { PlacePicker } from './PlacePicker';
import { DateNav } from './today/DateNav';
import { Card, ChoosePlace, ListRow, Notice, PageHeader, PageSkeleton, PlaceEyebrow } from './ui';

export function TodayView() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const hydrated = useAppStore((s) => s.hydrated);
  const place = useAppStore((s) => s.preferences.place);
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const monthSystem = useAppStore((s) => s.preferences.lunarMonthSystem);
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

  // Before today's sunrise the night Choghadiya and Hora still running belong to yesterday.
  const isToday = date !== null && date === today;
  const beforeSunrise = Boolean(isToday && result?.ok && result.p.sun.sunrise && nowMs !== null && nowMs < Date.parse(result.p.sun.sunrise));
  const prev = useMemo<Panchang | null>(() => {
    if (!beforeSunrise || !place || !date) return null;
    try {
      return computePanchang({ date: addDays(date, -1), location: place, timeZone: place.timeZone, options: { riseSet } });
    } catch {
      return null;
    }
  }, [beforeSunrise, place, date, riseSet]);

  if (!hydrated) return <PageSkeleton kind="today" />;

  if (!place) {
    return (
      <ChoosePlace>
        <PlacePicker autoFocus onSelect={(pl) => actions.setPreferences({ place: pl })} />
      </ChoosePlace>
    );
  }

  const go = (d: string) => router.replace(`/?date=${d}`, { scroll: false });

  let subline: string | null = null;
  if (result?.ok) {
    const p = result.p;
    const udaya = p.tithi[0]!;
    const month = p.lunarMonth[monthSystem];
    subline = [
      `${t(`paksha.${udaya.paksha}`)} ${t(`tithi.${udaya.key}`)}`,
      `${month.adhika ? `${t('term.adhika')} ` : ''}${t(`month.${month.key}`)} (${t(`term.${monthSystem}`)})`,
      `${t('term.vikramSamvat')} ${p.samvat.vikram}`,
    ].join(' · ');
  }

  return (
    <>
      <PageHeader
        variant="display"
        eyebrow={<PlaceEyebrow name={place.name} region={place.region} />}
        title={date ? formatDate(date) : t('common.loading')}
        lede={subline}
        actions={date ? <DateNav date={date} today={today} onGo={go} /> : null}
      />
      {result?.ok === false && (
        <Notice tone="error">
          {t('common.error')}: {result.message}
        </Notice>
      )}
      {result?.ok && <PanchangView p={result.p} nowMs={isToday ? nowMs : null} prev={prev} />}
      {result?.ok && (
        <Card variant="quiet" padding="flush">
          <ListRow href={`/companion?date=${date}`} icon="companion" title={t('companion.askAboutDay')} />
        </Card>
      )}
      <p className="muted t-body-sm">{t('disclaimer.observance')}</p>
    </>
  );
}
