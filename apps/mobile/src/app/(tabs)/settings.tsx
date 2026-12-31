import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { Alert, Linking, Share, StyleSheet, View } from 'react-native';
import { exportAppData, type NotificationRule } from '@astro-guru/domain';
import { LOCALE_NAMES, SUPPORTED_LOCALES } from '@astro-guru/i18n';
import { SwitchRow, TimeField } from '@/components/fields';
import { PlacePicker } from '@/components/PlacePicker';
import { Body, Button, Card, Choice, Screen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { getPermission, notificationsSupported, requestPermission, type PermissionState } from '@/lib/notifications';
import { useActions, useAppStore } from '@/lib/store';
import { space, useColors } from '@/lib/theme';

const MINUTES = [0, 5, 10, 15, 30, 60] as const;

function Reminders() {
  const t = useT();
  const c = useColors();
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
    <Card title={t('ui.reminders')}>
      <Body muted>{notificationsSupported ? t('ui.remindersLedeMobile') : t('ui.notificationsUnsupported')}</Body>
      {notificationsSupported && permission === 'denied' && (
        <View style={{ gap: space[2] }}>
          <Body>{t('ui.notificationsBlockedApp')}</Body>
          <Button label={t('ui.openSettings')} onPress={() => void Linking.openSettings()} />
        </View>
      )}
      {rules.map((r) => (
        <View key={r.id} style={[styles.rule, { borderColor: c.border }]}>
          <SwitchRow label={label(r)} value={r.enabled} disabled={!notificationsSupported} onChange={(v) => void setEnabled(r, v)} />
          {(r.kind === 'period' || r.kind === 'sun') && (
            <Choice
              label={t('ui.minutesBefore')}
              value={String(r.minutesBefore)}
              options={[...new Set([...MINUTES, r.minutesBefore])].sort((a, b) => a - b).map((m) => ({ value: String(m), label: String(m) }))}
              onChange={(v) => actions.upsertRule({ ...r, minutesBefore: Number(v) })}
            />
          )}
          {r.kind === 'tithi' && (
            <Choice
              label={t('ui.remindAt')}
              value={String(r.daysBefore)}
              options={[
                { value: '1', label: t('ui.dayBefore') },
                { value: '0', label: t('ui.sameDay') },
              ]}
              onChange={(v) => actions.upsertRule({ ...r, daysBefore: v === '1' ? 1 : 0 })}
            />
          )}
          {(r.kind === 'tithi' || r.kind === 'daily-summary') && <TimeField label={t('ui.time')} value={r.at} onChange={(at) => actions.upsertRule({ ...r, at })} />}
        </View>
      ))}
      <View style={[styles.rule, { borderColor: c.border }]}>
        <SwitchRow
          label={t('ui.quietHoursLabel')}
          value={quiet !== null}
          onChange={(on) => actions.setPreferences({ quietHours: on ? { start: '22:00', end: '06:00' } : null })}
        />
        {quiet && (
          <View style={styles.pair}>
            <View style={{ flex: 1 }}>
              <TimeField label={t('ui.quietStart')} value={quiet.start} onChange={(start) => actions.setPreferences({ quietHours: { ...quiet, start } })} />
            </View>
            <View style={{ flex: 1 }}>
              <TimeField label={t('ui.quietEnd')} value={quiet.end} onChange={(end) => actions.setPreferences({ quietHours: { ...quiet, end } })} />
            </View>
          </View>
        )}
      </View>
    </Card>
  );
}

function DataSection() {
  const t = useT();
  const actions = useActions();
  const state = useAppStore((s) => s);
  const [status, setStatus] = useState('');

  function onShare() {
    const json = exportAppData({
      schemaVersion: state.schemaVersion,
      profiles: state.profiles,
      activeProfileId: state.activeProfileId,
      preferences: state.preferences,
      notificationRules: state.notificationRules,
    });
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
    <Card title={t('ui.yourData')}>
      <Button label={t('ui.shareData')} onPress={onShare} />
      <Button label={t('ui.deleteData')} variant="danger" onPress={onDelete} />
      {status ? <Body accessibilityLiveRegion="polite">{status}</Body> : null}
    </Card>
  );
}

export default function SettingsScreen() {
  const t = useT();
  const router = useRouter();
  const hydrated = useAppStore((s) => s.hydrated);
  const prefs = useAppStore((s) => s.preferences);
  const actions = useActions();
  if (!hydrated) return <Screen>{null}</Screen>;

  return (
    <Screen>
      <Body muted>{t('ui.settingsLede')}</Body>
      <Card title={t('ui.defaultPlace')}>
        {prefs.place && <Body>{t('ui.currentPlace', { place: [prefs.place.name, prefs.place.region, prefs.place.countryCode].filter(Boolean).join(', ') })}</Body>}
        <PlacePicker onSelect={(place) => actions.setPreferences({ place })} />
      </Card>
      <Card title={t('ui.displaySection')}>
        <Choice
          label={t('ui.language')}
          value={prefs.language}
          options={SUPPORTED_LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l] }))}
          onChange={(language) => actions.setPreferences({ language })}
        />
        <Choice
          label={t('ui.theme')}
          value={prefs.theme}
          options={[
            { value: 'system', label: t('ui.themeSystem') },
            { value: 'light', label: t('ui.themeLight') },
            { value: 'dark', label: t('ui.themeDark') },
          ]}
          onChange={(theme) => actions.setPreferences({ theme })}
        />
        <Choice
          label={t('ui.timeFormat')}
          value={prefs.timeFormat}
          options={[
            { value: '12h', label: t('ui.time12') },
            { value: '24h', label: t('ui.time24') },
          ]}
          onChange={(timeFormat) => actions.setPreferences({ timeFormat })}
        />
      </Card>
      <Card title={t('ui.calculationSection')}>
        <Choice
          label={t('ui.monthSystem')}
          hint={t('ui.monthSystemHint')}
          value={prefs.lunarMonthSystem}
          options={[
            { value: 'purnimanta', label: t('term.purnimanta') },
            { value: 'amanta', label: t('term.amanta') },
          ]}
          onChange={(lunarMonthSystem) => actions.setPreferences({ lunarMonthSystem })}
        />
        <Choice
          label={t('ui.riseSetConvention')}
          value={prefs.riseSet}
          options={[
            { value: 'upper-limb-refracted', label: t('ui.riseSetUpper') },
            { value: 'center-unrefracted', label: t('ui.riseSetCenter') },
          ]}
          onChange={(riseSet) => actions.setPreferences({ riseSet })}
        />
      </Card>
      <Reminders />
      <DataSection />
      <Card title={t('nav.about')}>
        <Button label={t('ui.aboutTitle')} accessibilityRole="link" onPress={() => router.navigate('/about')} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  rule: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[2], gap: space[2] },
  pair: { flexDirection: 'row', gap: space[3] },
});
