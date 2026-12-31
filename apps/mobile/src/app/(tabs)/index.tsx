import { useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { addDays, computePanchang, localDateOf, parseCivilDate } from '@astro-guru/astrology-engine';
import { PanchangView } from '@/components/PanchangView';
import { PlacePicker } from '@/components/PlacePicker';
import { Body, Button, Card, Heading, Screen } from '@/components/ui';
import { useDateFormatter, useT } from '@/lib/i18n';
import { useActions, useAppStore } from '@/lib/store';
import { space, useColors } from '@/lib/theme';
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

export default function TodayScreen() {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string }>();
  const hydrated = useAppStore((s) => s.hydrated);
  const place = useAppStore((s) => s.preferences.place);
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const actions = useActions();
  const formatDate = useDateFormatter();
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
          <PlacePicker autoFocus onSelect={(pl) => actions.setPreferences({ place: pl })} />
        </Card>
      </Screen>
    );
  }

  const go = (d: string) => router.setParams({ date: d });

  return (
    <Screen>
      <View style={{ gap: space[1] }}>
        <Heading>{date ? formatDate(date) : t('common.loading')}</Heading>
        <Text style={{ color: c.textMuted }}>
          {place.name}
          {place.region ? `, ${place.region}` : ''}
        </Text>
      </View>
      {date && (
        <View style={styles.nav} accessibilityLabel={t('ui.dateNavigation')}>
          <Button label={`‹ ${t('common.previous')}`} onPress={() => go(addDays(date, -1))} />
          {today && date !== today ? <Button label={t('common.today')} onPress={() => go(today)} /> : null}
          <Button label={`${t('common.next')} ›`} onPress={() => go(addDays(date, 1))} />
        </View>
      )}
      {result?.ok === false && (
        <Text accessibilityRole="alert" style={{ color: c.inauspicious }}>
          {t('common.error')}: {result.message}
        </Text>
      )}
      {result?.ok && <PanchangView p={result.p} nowMs={date === today ? nowMs : null} />}
      {result?.ok && date ? (
        <Button label={t('companion.askAboutDay')} accessibilityRole="link" onPress={() => router.navigate({ pathname: '/companion', params: { date } })} />
      ) : null}
      <Body muted>{t('disclaimer.observance')}</Body>
    </Screen>
  );
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
});
