import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'expo-router';
import { Alert, Linking, Share, StyleSheet, View } from 'react-native';
import { appDataOf, exportAppData, type NotificationRule } from '@astro-guru/domain';
import { LOCALE_NAMES, SUPPORTED_LOCALES } from '@astro-guru/i18n';
import { SwitchRow, TimeField } from '@/components/fields';
import { PlacePicker } from '@/components/PlacePicker';
import { AppText, Button, Card, Choice, ListRow, Notice, Rows, Screen, ScreenSkeleton, Section, SegmentedControl, visuallyHidden } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { getPermission, notificationsSupported, requestPermission, type PermissionState } from '@/lib/notifications';
import { useActions, useAppStore } from '@/lib/store';
import { space } from '@/lib/theme';

const MINUTES = [0, 5, 10, 15, 30, 60] as const;

/** One row of a flush settings card. */
function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

function Reminders() {
  const t = useT();
  const rules = useAppStore((s) => s.notificationRules);
  const quiet = useAppStore((s) => s.preferences.quietHours);
  const actions = useActions();
  const [permission, setPermission] = useState<PermissionState>('undetermined');

  useEffect(() => {
    void getPermission().then(setPermission);
  }, []);

  async function setEnabled(rule: NotificationRule, enabled: boolean) {
    actions.upsertRule({ ...rule, enabled });
    if (enabled && permission !== 'granted') setPermission(await requestPermission());
  }

  const label = (r: NotificationRule) =>
    r.kind === 'period' ? t(`period.${r.period}`) : r.kind === 'tithi' ? t(`tithi.${r.tithi}`) : r.kind === 'sun' ? t(`term.${r.event}`) : t('ui.dailySummary');

  return (
    <Section title={t('ui.reminders')} description={notificationsSupported ? t('ui.remindersLedeMobile') : t('ui.notificationsUnsupported')}>
      {notificationsSupported && permission === 'denied' ? (
        <Notice tone="attention" action={<Button label={t('ui.openSettings')} onPress={() => void Linking.openSettings()} style={{ alignSelf: 'flex-start' }} />}>
          {t('ui.notificationsBlockedApp')}
        </Notice>
      ) : null}
      <Card padding="flush">
        <Rows>
          {rules.map((r) => (
            <Row key={r.id}>
              <SwitchRow label={label(r)} value={r.enabled} disabled={!notificationsSupported} onChange={(v) => void setEnabled(r, v)} />
              {r.kind === 'period' || r.kind === 'sun' ? (
                <SegmentedControl
                  legend={t('ui.minutesBefore')}
                  value={String(r.minutesBefore)}
                  options={[...new Set([...MINUTES, r.minutesBefore])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: String(m) }))}
                  onChange={(v) => actions.upsertRule({ ...r, minutesBefore: Number(v) })}
                  compact
                />
              ) : null}
              {r.kind === 'tithi' ? (
                <SegmentedControl
                  legend={t('ui.remindAt')}
                  value={String(r.daysBefore)}
                  options={[
                    { value: '1', label: t('ui.dayBefore') },
                    { value: '0', label: t('ui.sameDay') },
                  ]}
                  onChange={(v) => actions.upsertRule({ ...r, daysBefore: v === '1' ? 1 : 0 })}
                />
              ) : null}
              {r.kind === 'tithi' || r.kind === 'daily-summary' ? <TimeField label={t('ui.time')} value={r.at} onChange={(at) => actions.upsertRule({ ...r, at })} /> : null}
            </Row>
          ))}
          <Row key="quiet">
            <SwitchRow
              label={t('ui.quietHoursLabel')}
              value={quiet !== null}
              onChange={(on) => actions.setPreferences({ quietHours: on ? { start: '22:00', end: '06:00' } : null })}
            />
            {quiet ? (
              <View style={styles.pair}>
                <View style={{ flex: 1 }}>
                  <TimeField label={t('ui.quietStart')} value={quiet.start} onChange={(start) => actions.setPreferences({ quietHours: { ...quiet, start } })} />
                </View>
                <View style={{ flex: 1 }}>
                  <TimeField label={t('ui.quietEnd')} value={quiet.end} onChange={(end) => actions.setPreferences({ quietHours: { ...quiet, end } })} />
                </View>
              </View>
            ) : null}
          </Row>
        </Rows>
      </Card>
    </Section>
  );
}

function DataSection() {
  const t = useT();
  const actions = useActions();
  const state = useAppStore((s) => s);
  const [status, setStatus] = useState('');

  function onShare() {
    const json = exportAppData(appDataOf(state));
    void Share.share({ title: t('ui.exportData'), message: json });
  }

  function onDelete() {
    Alert.alert(t('ui.deleteTitle'), t('ui.deleteConfirm'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => {
          void actions.resetAll().then(() => setStatus(t('ui.deleted')));
        },
      },
    ]);
  }

  return (
    <Section title={t('ui.yourData')}>
      <Card>
        <View style={styles.buttons}>
          <Button label={t('ui.shareData')} icon="share" onPress={onShare} />
          <Button label={t('ui.deleteData')} icon="delete" variant="danger" onPress={onDelete} />
        </View>
        {/* Always mounted so the live region announces the change; takes no space while empty. */}
        <AppText variant="body" aria-live="polite" accessibilityLiveRegion="polite" style={status ? undefined : visuallyHidden}>
          {status}
        </AppText>
      </Card>
    </Section>
  );
}

export default function SettingsScreen() {
  const t = useT();
  const router = useRouter();
  const hydrated = useAppStore((s) => s.hydrated);
  const prefs = useAppStore((s) => s.preferences);
  const actions = useActions();
  if (!hydrated) {
    return (
      <Screen>
        <ScreenSkeleton />
      </Screen>
    );
  }

  return (
    <Screen>
      {/* The stack header carries the "Settings" title (and heading). */}
      <AppText variant="bodyLg" tone="muted">
        {t('ui.settingsLede')}
      </AppText>
      <Section title={t('ui.defaultPlace')}>
        <Card>
          {prefs.place ? (
            <AppText variant="body">{t('ui.currentPlace', { place: [prefs.place.name, prefs.place.region, prefs.place.countryCode].filter(Boolean).join(', ') })}</AppText>
          ) : null}
          <PlacePicker onSelect={(place) => actions.setPreferences({ place })} />
        </Card>
      </Section>
      <Section title={t('ui.displaySection')}>
        <Card padding="flush">
          <Rows>
            <Row key="language">
              <SegmentedControl
                legend={t('ui.language')}
                value={prefs.language}
                options={SUPPORTED_LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l] }))}
                optionLang={(l) => l}
                onChange={(language) => actions.setPreferences({ language })}
              />
            </Row>
            <Row key="theme">
              <SegmentedControl
                legend={t('ui.theme')}
                value={prefs.theme}
                options={[
                  { value: 'system', label: t('ui.themeSystem') },
                  { value: 'light', label: t('ui.themeLight') },
                  { value: 'dark', label: t('ui.themeDark') },
                ]}
                onChange={(theme) => actions.setPreferences({ theme })}
              />
            </Row>
            <Row key="time">
              <SegmentedControl
                legend={t('ui.timeFormat')}
                value={prefs.timeFormat}
                options={[
                  { value: '12h', label: t('ui.time12') },
                  { value: '24h', label: t('ui.time24') },
                ]}
                onChange={(timeFormat) => actions.setPreferences({ timeFormat })}
              />
            </Row>
          </Rows>
        </Card>
      </Section>
      <Section title={t('ui.calculationSection')}>
        <Card padding="flush">
          <Rows>
            <Row key="month">
              <SegmentedControl
                legend={t('ui.monthSystem')}
                hint={t('ui.monthSystemHint')}
                value={prefs.lunarMonthSystem}
                options={[
                  { value: 'purnimanta', label: t('term.purnimanta') },
                  { value: 'amanta', label: t('term.amanta') },
                ]}
                onChange={(lunarMonthSystem) => actions.setPreferences({ lunarMonthSystem })}
              />
            </Row>
            <Row key="riseSet">
              <Choice
                label={t('ui.riseSetConvention')}
                value={prefs.riseSet}
                options={[
                  { value: 'upper-limb-refracted', label: t('ui.riseSetUpper') },
                  { value: 'center-unrefracted', label: t('ui.riseSetCenter') },
                ]}
                onChange={(riseSet) => actions.setPreferences({ riseSet })}
              />
            </Row>
          </Rows>
        </Card>
      </Section>
      <Reminders />
      <DataSection />
      <Section title={t('nav.about')}>
        <Card padding="flush">
          <ListRow icon="about" title={t('ui.aboutTitle')} onPress={() => router.push('/about')} />
        </Card>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { paddingVertical: space[4], paddingHorizontal: space[5], gap: space[3] },
  pair: { flexDirection: 'row', gap: space[3] },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space[3] },
});
