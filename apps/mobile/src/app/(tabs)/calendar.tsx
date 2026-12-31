import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { computeMonthSummaries, computePanchang, localDateOf, weekdayOf, type DaySummary, type RiseSetConvention, type TithiKey } from '@astro-guru/astrology-engine';
import type { Place } from '@astro-guru/domain';
import { INTL_TAGS } from '@astro-guru/i18n';
import { PlacePicker } from '@/components/PlacePicker';
import { Body, Button, Card, Heading, Screen } from '@/components/ui';
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useAppStore } from '@/lib/store';
import { font, radius, space, useColors } from '@/lib/theme';
import { useNow } from '@/lib/useNow';

const MARKED: ReadonlySet<TithiKey> = new Set(['ekadashi', 'purnima', 'amavasya']);

/** Tithi number within its paksha (1–15) at sunrise, shown under the date. */
function pakshaDay(d: DaySummary): number {
  const n = d.tithis[0]!.number;
  return n > 15 ? n - 15 : n;
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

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

export default function CalendarScreen() {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  const locale = useLocale();
  const hydrated = useAppStore((s) => s.hydrated);
  const place = useAppStore((s) => s.preferences.place);
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const monthSystem = useAppStore((s) => s.preferences.lunarMonthSystem);
  const setPreferences = useAppStore((s) => s.actions.setPreferences);
  const formatDate = useDateFormatter();
  const nowMs = useNow();
  const today = place ? localDateOf(nowMs, place.timeZone) : null;
  const [chosen, setChosen] = useState<string | null>(null);
  const ym = chosen ?? today?.slice(0, 7) ?? null;
  const month = useMonthData(place, ym, riseSet, monthSystem);

  if (!hydrated) {
    return (
      <Screen>
        <ActivityIndicator accessibilityLabel={t('common.loading')} />
      </Screen>
    );
  }
  if (!place) {
    return (
      <Screen>
        <Card>
          <Heading>{t('ui.choosePlaceTitle')}</Heading>
          <Body muted>{t('ui.choosePlaceLede')}</Body>
          <PlacePicker onSelect={(pl) => setPreferences({ place: pl })} />
        </Card>
      </Screen>
    );
  }
  if (!ym || !month) return <Screen>{null}</Screen>;

  const tag = INTL_TAGS[locale];
  const title = new Intl.DateTimeFormat(tag, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(month.y, month.m - 1, 1));
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(tag, { weekday: 'narrow', timeZone: 'UTC' }).format(Date.UTC(2023, 0, 1 + i)));
  const lunarName = (l: { key: string; adhika: boolean }) => (l.adhika ? `${t('term.adhika')} ` : '') + t(`month.${l.key}`);
  const [l0, l1] = month.lunar;
  const lunarText = l0.key === l1.key && l0.adhika === l1.adhika ? lunarName(l0) : t('common.range', { start: lunarName(l0), end: lunarName(l1) });
  const tithiText = (d: DaySummary) =>
    d.tithis.map((x, i) => (i > 0 && x.paksha === d.tithis[i - 1]!.paksha ? t(`tithi.${x.key}`) : `${t(`paksha.${x.paksha}`)} ${t(`tithi.${x.key}`)}`)).join(', ');

  const cells: (DaySummary | null)[] = [...Array.from({ length: weekdayOf(month.days[0]!.date) }, () => null), ...month.days];
  while (cells.length % 7) cells.push(null);
  const observances = month.days.filter((d) => d.tithis.some((x) => MARKED.has(x.key)));
  const open = (date: string) => router.navigate({ pathname: '/', params: { date } });

  return (
    <Screen>
      <View style={{ gap: space[1] }}>
        <Heading>{title}</Heading>
        <Text style={{ color: c.textMuted }}>
          {lunarText} ({t(`term.${monthSystem}`)}) · {place.name}
        </Text>
      </View>
      <View style={styles.nav}>
        <Button label={`‹ ${t('ui.previousMonth')}`} onPress={() => setChosen(shiftMonth(ym, -1))} />
        {today && today.slice(0, 7) !== ym ? <Button label={t('ui.thisMonth')} onPress={() => setChosen(null)} /> : null}
        <Button label={`${t('ui.nextMonth')} ›`} onPress={() => setChosen(shiftMonth(ym, 1))} />
      </View>

      <View accessibilityLabel={title}>
        <View style={styles.week} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          {weekdays.map((w, i) => (
            <Text key={i} style={[styles.weekday, { color: c.textMuted }]}>
              {w}
            </Text>
          ))}
        </View>
        {Array.from({ length: cells.length / 7 }, (_, r) => (
          <View key={r} style={styles.week}>
            {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
              if (!d) return <View key={i} style={[styles.cell, { borderColor: 'transparent' }]} />;
              const isToday = d.date === today;
              const marker = d.tithis.find((x) => MARKED.has(x.key));
              return (
                <Pressable
                  key={d.date}
                  accessibilityRole="button"
                  // Starts with the visible text (day and tithi numbers) so the name contains the label (WCAG 2.5.3).
                  accessibilityLabel={`${Number(d.date.slice(8))} ${pakshaDay(d)}: ${isToday ? `${t('common.today')}, ` : ''}${formatDate(d.date)}, ${tithiText(d)}`}
                  onPress={() => open(d.date)}
                  style={({ pressed }) => [
                    styles.cell,
                    { borderColor: c.border },
                    isToday && { borderColor: c.accent, borderWidth: 2 },
                    pressed && { backgroundColor: c.accentSoft },
                  ]}
                >
                  {/* One text run so the visible text reads "15 12", matching the start of the label. */}
                  <Text style={{ textAlign: 'center' }}>
                    <Text style={{ color: c.text, fontWeight: '700', fontSize: font.size.md }}>{Number(d.date.slice(8))}</Text>
                    {'\n'}
                    <Text style={{ color: c.textMuted, fontSize: font.size.xs }}>{pakshaDay(d)}</Text>
                  </Text>
                  {marker ? <View style={[styles.dot, { backgroundColor: c.accent }]} /> : null}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      <Body muted>{t('ui.calendarLede')}</Body>

      {observances.length > 0 && (
        <Card title={t('ui.observanceDays')}>
          {observances.map((d) => (
            <Pressable key={d.date} accessibilityRole="button" onPress={() => open(d.date)} style={styles.obs}>
              <Text style={{ color: c.text, fontWeight: '600', fontSize: font.size.md }}>{tithiText(d)}</Text>
              <Text style={{ color: c.textMuted, fontSize: font.size.sm }}>{formatDate(d.date)}</Text>
            </Pressable>
          ))}
        </Card>
      )}
      <Body muted>{t('disclaimer.observance')}</Body>
    </Screen>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: font.size.sm, fontWeight: '600', paddingVertical: space[1] },
  cell: { flex: 1, aspectRatio: 0.8, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radius.sm },
  dot: { width: 6, height: 6, borderRadius: 3 },
  obs: { minHeight: 44, paddingVertical: space[2], gap: 2 },
});
