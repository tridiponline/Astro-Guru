import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { addDays, computeMonthSummaries, computePanchang, localDateOf, weekdayOf, type DaySummary, type RiseSetConvention, type TithiKey } from '@astro-guru/astrology-engine';
import { pakshaDayNumber, type Place } from '@astro-guru/domain';
import { INTL_TAGS } from '@astro-guru/i18n';
import { MoonGlyph, type MoonKind } from '@/components/icons';
import { ChoosePlace, PlaceEyebrow } from '@/components/PlacePicker';
import { AppText, Button, Card, IconButton, ListRow, PageHeader, Rows, Screen, ScreenSkeleton, Section } from '@/components/ui';
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useAppStore } from '@/lib/store';
import { radius, space, useColors } from '@/lib/theme';
import { useNow } from '@/lib/useNow';

const MARKED: ReadonlySet<TithiKey> = new Set(['ekadashi', 'purnima', 'amavasya']);

/** Tithi number within its paksha (1–15) at sunrise, shown under the date. */
const pakshaDay = (d: DaySummary) => pakshaDayNumber(d.tithis[0]!.number);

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
        <ScreenSkeleton variant="calendar" />
      </Screen>
    );
  }
  if (!place) {
    return (
      <Screen>
        <ChoosePlace onSelect={(pl) => setPreferences({ place: pl })} />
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

  // Laid out by date, so a date the zone's clock skipped (Pacific/Apia 2011-12-30) stays an empty cell.
  const firstDate = `${month.y}-${String(month.m).padStart(2, '0')}-01`;
  const byDate = new Map(month.days.map((d) => [d.date, d]));
  const cells: (DaySummary | null)[] = Array.from({ length: weekdayOf(firstDate) }, () => null);
  for (let date = firstDate; date.slice(0, 7) === firstDate.slice(0, 7); date = addDays(date, 1)) cells.push(byDate.get(date) ?? null);
  while (cells.length % 7) cells.push(null);
  const observances = month.days.filter((d) => d.tithis.some((x) => MARKED.has(x.key)));
  const open = (date: string) => router.navigate({ pathname: '/', params: { date } });
  const glyphOf = (d: DaySummary): MoonKind | null => (d.tithis.find((x) => MARKED.has(x.key))?.key as MoonKind | undefined) ?? null;

  return (
    <Screen>
      <PageHeader
        title={title}
        eyebrow={<PlaceEyebrow place={place} />}
        lede={`${lunarText} (${t(`term.${monthSystem}`)})`}
        actions={
          <View style={styles.nav}>
            <IconButton icon="chevronLeft" label={t('ui.previousMonth')} onPress={() => setChosen(shiftMonth(ym, -1))} />
            {today && today.slice(0, 7) !== ym ? <Button label={t('ui.thisMonth')} onPress={() => setChosen(null)} /> : null}
            <IconButton icon="chevronRight" label={t('ui.nextMonth')} onPress={() => setChosen(shiftMonth(ym, 1))} />
          </View>
        }
      />
      <AppText variant="bodySm" tone="muted">
        {`${t('ui.calendarLede')} ${t('ui.markers')}`}
      </AppText>

      <Card padding="flush">
        <View accessibilityLabel={title}>
          <View style={styles.week} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden aria-hidden>
            {weekdays.map((w, i) => (
              <AppText key={i} variant="eyebrow" tone="muted" style={styles.weekday}>
                {w}
              </AppText>
            ))}
          </View>
          {Array.from({ length: cells.length / 7 }, (_, r) => (
            <View key={r} style={[styles.week, { borderTopWidth: 1, borderTopColor: c.divider }]}>
              {cells.slice(r * 7, r * 7 + 7).map((d, i) => {
                const edge = i > 0 ? { borderLeftWidth: 1, borderLeftColor: c.divider } : null;
                if (!d) return <View key={i} style={[styles.cell, edge]} />;
                const isToday = d.date === today;
                const glyph = glyphOf(d);
                return (
                  <Pressable
                    key={d.date}
                    accessibilityRole="button"
                    // Starts with the visible text (day and tithi numbers) so the name contains the label (WCAG 2.5.3).
                    accessibilityLabel={`${Number(d.date.slice(8))} ${pakshaDay(d)}: ${isToday ? `${t('common.today')}, ` : ''}${formatDate(d.date)}, ${tithiText(d)}`}
                    accessibilityState={{ selected: isToday }}
                    {...(isToday ? ({ 'aria-current': 'date' } as object) : {})}
                    onPress={() => open(d.date)}
                    style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.cell, edge, (pressed || hovered) && { backgroundColor: c.surfaceSunken }]}
                  >
                    {/* Today's number sits in a 32px accent circle with the paksha day clear below it.
                        The visible text reads "15 12", the start of the label (WCAG 2.5.3): the hair
                        space before the paksha day separates the two numbers without moving them. */}
                    <View style={[styles.dayCircle, isToday && { backgroundColor: c.accent }]}>
                      <AppText variant="body" weight={600} maxFontSizeMultiplier={1.5} style={[styles.dayText, { color: isToday ? c.onAccent : c.text }]}>
                        {String(Number(d.date.slice(8)))}
                      </AppText>
                    </View>
                    <AppText variant="caption" tone="muted" lang="en" maxFontSizeMultiplier={1.5} style={styles.pakshaDay}>
                      {`\u200A${pakshaDay(d)}`}
                    </AppText>
                    {glyph ? <MoonGlyph kind={glyph} size={8} /> : <View style={styles.noGlyph} />}
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </Card>

      {observances.length > 0 && (
        <Section title={t('ui.observanceDays')}>
          <Card padding="flush">
            <Rows>
              {observances.map((d) => (
                <ListRow
                  key={d.date}
                  leading={<MoonGlyph kind={glyphOf(d) ?? 'ekadashi'} size={12} />}
                  title={tithiText(d)}
                  description={formatDate(d.date)}
                  onPress={() => open(d.date)}
                />
              ))}
            </Rows>
          </Card>
        </Section>
      )}
      <AppText variant="bodySm" tone="muted">
        {t('disclaimer.observance')}
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', paddingVertical: space[2] },
  cell: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', paddingVertical: space[1], gap: 2 },
  // 32px, as on the web: today's accent circle is drawn by this box, so it never reaches the paksha day.
  dayCircle: { minWidth: 32, minHeight: 32, paddingHorizontal: 2, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: 16, lineHeight: 20, textAlign: 'center', fontVariant: ['tabular-nums'] },
  pakshaDay: { fontSize: 12, lineHeight: 16, textAlign: 'center' },
  noGlyph: { height: 8 },
});
