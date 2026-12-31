import { useEffect, useState } from 'react';
import { Alert, Linking, Share, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { exportAppData, type NotificationRule } from '@astro-guru/domain';
import { LOCALE_NAMES, SUPPORTED_LOCALES } from '@astro-guru/i18n';
import { PlacePicker } from '@/components/PlacePicker';
import { Body, Button, Card, Choice, Screen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { getPermission, notificationsSupported, requestPermission, type PermissionState } from '@/lib/notifications';
import { useActions, useAppStore } from '@/lib/store';
import { font, minTouchTarget, radius, space, useColors } from '@/lib/theme';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MINUTES = [0, 5, 10, 15, 30, 60] as const;

/** HH:MM text field that commits only valid times. */
function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const c = useColors();
  const [text, setText] = useState(value);
  // Follow outside changes (e.g. data import) without an effect.
  const [committed, setCommitted] = useState(value);
  if (value !== committed) {
    setCommitted(value);
    setText(value);
  }
  return (
    <View style={{ gap: space[1] }}>
      <Text style={{ color: c.text, fontWeight: '600' }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={text}
        onChangeText={(v) => {
          setText(v);
          if (TIME_RE.test(v)) onChange(v);
        }}
        placeholder="HH:MM"
        placeholderTextColor={c.textMuted}
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        style={[styles.input, { borderColor: TIME_RE.test(text) ? c.border : c.inauspicious, color: c.text, backgroundColor: c.surface }]}
      />
    </View>
  );
}

function SwitchRow({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <View style={styles.switchRow}>
      <Text style={{ color: c.text, fontSize: font.size.md, fontWeight: '600', flex: 1 }}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: c.accent, false: c.border }}
        thumbColor={c.surface}
      />
    </View>
  );
}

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
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: font.size.md },
  switchRow: { minHeight: minTouchTarget, flexDirection: 'row', alignItems: 'center', gap: space[3] },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[2], gap: space[2] },
  pair: { flexDirection: 'row', gap: space[3] },
});
