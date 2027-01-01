import { useMemo } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { addDays, computePanchang, localDateOf, parseCivilDate, type Panchang } from '@astro-guru/astrology-engine';
import { PanchangView } from '@/components/PanchangView';
import { ChoosePlace, PlaceEyebrow } from '@/components/PlacePicker';
import { DateNav } from '@/components/today/DateNav';
import { AppText, Card, ListRow, Notice, PageHeader, Screen, ScreenSkeleton } from '@/components/ui';
import { useDateFormatter, useT } from '@/lib/i18n';
import { useActions, useAppStore } from '@/lib/store';
import { useNow } from '@/lib/useNow';

function isSupportedDate(s: string | undefined): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s) || s < '1900-01-01' || s > '2100-12-31') return false;
  try {
    parseCivilDate(s);
    return true;
  } catch {
    return false;
  }
}

/** Udaya tithi, lunar month and Vikram Samvat: the subline under the date. */
function useSubline() {
  const t = useT();
  const monthSystem = useAppStore((s) => s.preferences.lunarMonthSystem);
  return (p: Panchang) => {
    const tithi = p.tithi[0]!;
    const month = p.lunarMonth[monthSystem];
    return [
      `${t(`paksha.${tithi.paksha}`)} ${t(`tithi.${tithi.key}`)}`,
      `${month.adhika ? `${t('term.adhika')} ` : ''}${t(`month.${month.key}`)} (${t(`term.${monthSystem}`)})`,
      `${t('term.vikramSamvat')} ${p.samvat.vikram}`,
    ].join(' · ');
  };
}

export default function TodayScreen() {
  const t = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string }>();
  const hydrated = useAppStore((s) => s.hydrated);
  const place = useAppStore((s) => s.preferences.place);
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const actions = useActions();
  const formatDate = useDateFormatter();
  const subline = useSubline();
  const nowMs = useNow();

  const today = place ? localDateOf(nowMs, place.timeZone) : null;
  const date = isSupportedDate(params.date) ? params.date : today;

  const result = useMemo(() => {
    if (!place || !date) return null;
    try {
      return { ok: true as const, p: computePanchang({ date, location: place, timeZone: place.timeZone, options: { riseSet } }) };
    } catch (e) {
      return { ok: false as const, message: e instanceof Error ? e.message : String(e) };
    }
  }, [place, date, riseSet]);

  // Before today's sunrise the previous night's choghadiya and hora are still in force.
  const sunrise = result?.ok && date === today && result.p.sun.sunrise ? Date.parse(result.p.sun.sunrise) : null;
  const beforeSunrise = sunrise !== null && nowMs < sunrise;
  const prev = useMemo(
    () => (beforeSunrise && place && date ? computePanchang({ date: addDays(date, -1), location: place, timeZone: place.timeZone, options: { riseSet } }) : null),
    [beforeSunrise, place, date, riseSet],
  );

  if (!hydrated) {
    return (
      <Screen>
        <ScreenSkeleton variant="today" />
      </Screen>
    );
  }

  if (!place) {
    return (
      <Screen>
        <ChoosePlace autoFocus onSelect={(pl) => actions.setPreferences({ place: pl })} />
      </Screen>
    );
  }

  const go = (d: string) => router.setParams({ date: d });

  return (
    <Screen>
      <PageHeader
        variant="display"
        title={date ? formatDate(date) : t('common.loading')}
        eyebrow={<PlaceEyebrow place={place} />}
        lede={result?.ok ? subline(result.p) : undefined}
        actions={date ? <DateNav date={date} today={today} onGo={go} /> : undefined}
      />
      {result?.ok === false && <Notice tone="error">{`${t('common.error')}: ${result.message}`}</Notice>}
      {result?.ok && <PanchangView p={result.p} nowMs={date === today ? nowMs : null} prev={prev} />}
      {result?.ok && date ? (
        <Card variant="quiet" padding="flush">
          <ListRow icon="companion" title={t('companion.askAboutDay')} onPress={() => router.navigate({ pathname: '/companion', params: { date } })} />
        </Card>
      ) : null}
      <AppText variant="bodySm" tone="muted">
        {t('disclaimer.observance')}
      </AppText>
    </Screen>
  );
}
