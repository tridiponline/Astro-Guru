'use client';

import { useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from 'react';
import { appDataOf, exportAppData, ImportError, importAppData, type AppData, type AppState, type NotificationRule } from '@astro-guru/domain';
import { LOCALE_NAMES, SUPPORTED_LOCALES, isLocale } from '@astro-guru/i18n';
import { useActions, useAppStore } from '@/lib/store';
import { useT } from '@/lib/i18n';
import { PlacePicker } from './PlacePicker';
import { Button, Card, ChoiceList, ListRow, Notice, PageHeader, PageSkeleton, Section, SegmentedControl } from './ui';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** A settings group: a Section holding one flush card whose rows are separated by dividers. */
function Group({ id, title, description, children }: { id: string; title: string; description?: string; children: ReactNode }) {
  return (
    <Section id={id} title={title} description={description}>
      <Card padding="flush" className="group-list">
        {children}
      </Card>
    </Section>
  );
}

export function toAppData(s: AppState): AppData {
  return appDataOf(s);
}

function download(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SettingsView() {
  const t = useT();
  const hydrated = useAppStore((s) => s.hydrated);
  const prefs = useAppStore((s) => s.preferences);
  const actions = useActions();

  if (!hydrated) return <PageSkeleton />;

  return (
    <>
      <PageHeader title={t('nav.settings')} lede={t('ui.settingsLede')} />
      <div className="settings">
        <Group id="place" title={t('ui.defaultPlace')}>
          {prefs.place && (
            <p className="group-list__row">
              {t('ui.currentPlace', {
                place: [prefs.place.name, prefs.place.region, prefs.place.countryCode].filter(Boolean).join(', '),
              })}
            </p>
          )}
          <div className="group-list__row">
            <PlacePicker onSelect={(place) => actions.setPreferences({ place })} />
          </div>
        </Group>

        <Group id="display" title={t('ui.displaySection')}>
          <div className="group-list__row field">
            <label htmlFor="language">{t('ui.language')}</label>
            <select id="language" value={prefs.language} onChange={(e) => isLocale(e.target.value) && actions.setPreferences({ language: e.target.value })}>
              {SUPPORTED_LOCALES.map((l) => (
                <option key={l} value={l} lang={l}>
                  {LOCALE_NAMES[l]}
                </option>
              ))}
            </select>
          </div>
          <div className="group-list__row">
            <SegmentedControl
              legend={t('ui.theme')}
              name="theme"
              value={prefs.theme}
              onChange={(theme) => actions.setPreferences({ theme })}
              options={[
                { value: 'system', label: t('ui.themeSystem') },
                { value: 'light', label: t('ui.themeLight') },
                { value: 'dark', label: t('ui.themeDark') },
              ]}
            />
          </div>
          <div className="group-list__row">
            <SegmentedControl
              legend={t('ui.timeFormat')}
              name="time-format"
              value={prefs.timeFormat}
              onChange={(timeFormat) => actions.setPreferences({ timeFormat })}
              options={[
                { value: '12h', label: t('ui.time12') },
                { value: '24h', label: t('ui.time24') },
              ]}
            />
          </div>
        </Group>

        <Group id="calculation" title={t('ui.calculationSection')}>
          <div className="group-list__row">
            <SegmentedControl
              legend={t('ui.monthSystem')}
              hint={t('ui.monthSystemHint')}
              name="month-system"
              value={prefs.lunarMonthSystem}
              onChange={(lunarMonthSystem) => actions.setPreferences({ lunarMonthSystem })}
              options={[
                { value: 'purnimanta', label: t('term.purnimanta') },
                { value: 'amanta', label: t('term.amanta') },
              ]}
            />
          </div>
          <div className="group-list__row">
            <ChoiceList
              label={t('ui.riseSetConvention')}
              name="rise-set"
              value={prefs.riseSet}
              onChange={(riseSet) => actions.setPreferences({ riseSet })}
              options={[
                { value: 'upper-limb-refracted', label: t('ui.riseSetUpper') },
                { value: 'center-unrefracted', label: t('ui.riseSetCenter') },
              ]}
            />
          </div>
        </Group>

        <Reminders />
        <DataSection />

        <Group id="about-app" title={t('nav.about')}>
          <ListRow href="/about" icon="about" title={t('ui.aboutTitle')} />
        </Group>
      </div>
    </>
  );
}

type Permission = NotificationPermission | 'unsupported';

function subscribePermission(onChange: () => void) {
  // The Permissions API reports changes made in browser settings.
  let status: PermissionStatus | null = null;
  navigator.permissions
    ?.query({ name: 'notifications' })
    .then((s) => {
      status = s;
      s.addEventListener('change', onChange);
    })
    .catch(() => {});
  return () => status?.removeEventListener('change', onChange);
}
const readPermission = (): Permission => ('Notification' in window ? Notification.permission : 'unsupported');

function Reminders() {
  const t = useT();
  const rules = useAppStore((s) => s.notificationRules);
  const quiet = useAppStore((s) => s.preferences.quietHours);
  const actions = useActions();
  const permission = useSyncExternalStore(subscribePermission, readPermission, () => 'default' as Permission);
  const [requested, setRequested] = useState<Permission | null>(null);
  const effective = requested ?? permission;

  async function setEnabled(rule: NotificationRule, enabled: boolean) {
    actions.upsertRule({ ...rule, enabled });
    if (enabled && effective === 'default') setRequested(await Notification.requestPermission());
  }

  const ruleLabel = (r: NotificationRule) =>
    r.kind === 'period'
      ? t(`period.${r.period}`)
      : r.kind === 'tithi'
        ? t(`tithi.${r.tithi}`)
        : r.kind === 'sun'
          ? t(`term.${r.event}`)
          : t('ui.dailySummary');

  return (
    <Group id="reminders" title={t('ui.reminders')} description={t('ui.remindersLede')}>
      {(effective === 'unsupported' || effective === 'denied') && (
        <div className="group-list__row">
          <Notice tone="attention">
            <p>{t(effective === 'unsupported' ? 'ui.notificationsUnsupported' : 'ui.notificationsBlocked')}</p>
          </Notice>
        </div>
      )}
      <ul className="group-list__list">
        {rules.map((r) => {
          const label = ruleLabel(r);
          return (
            <li key={r.id} className="group-list__row">
              <fieldset className="reminder-rule">
                <legend className="t-label">{label}</legend>
                <label className="check">
                  <input type="checkbox" checked={r.enabled} disabled={effective === 'unsupported'} onChange={(e) => void setEnabled(r, e.target.checked)} />
                  {r.enabled ? t('common.on') : t('common.off')}
                </label>
                <div className="reminder-rule__fields">
                  {(r.kind === 'period' || r.kind === 'sun') && (
                    <div className="field">
                      <label htmlFor={`${r.id}-minutes`}>{t('ui.minutesBefore')}</label>
                      <input
                        id={`${r.id}-minutes`}
                        type="number"
                        min={0}
                        max={180}
                        step={5}
                        value={r.minutesBefore}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isInteger(v) && v >= 0 && v <= 180) actions.upsertRule({ ...r, minutesBefore: v });
                        }}
                      />
                    </div>
                  )}
                  {r.kind === 'tithi' && (
                    <div className="field">
                      <label htmlFor={`${r.id}-when`}>{t('ui.remindAt')}</label>
                      <select id={`${r.id}-when`} value={r.daysBefore} onChange={(e) => actions.upsertRule({ ...r, daysBefore: e.target.value === '1' ? 1 : 0 })}>
                        <option value={1}>{t('ui.dayBefore')}</option>
                        <option value={0}>{t('ui.sameDay')}</option>
                      </select>
                    </div>
                  )}
                  {(r.kind === 'tithi' || r.kind === 'daily-summary') && (
                    <div className="field">
                      <label htmlFor={`${r.id}-at`}>{t('ui.time')}</label>
                      <input id={`${r.id}-at`} type="time" value={r.at} onChange={(e) => TIME_RE.test(e.target.value) && actions.upsertRule({ ...r, at: e.target.value })} />
                    </div>
                  )}
                </div>
              </fieldset>
            </li>
          );
        })}
      </ul>
      <fieldset className="group-list__row reminder-rule">
        <legend className="t-label">{t('ui.quietHoursLabel')}</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={quiet !== null}
            onChange={(e) => actions.setPreferences({ quietHours: e.target.checked ? { start: '22:00', end: '06:00' } : null })}
          />
          {quiet ? t('ui.quietHours', { start: quiet.start, end: quiet.end }) : t('common.off')}
        </label>
        {quiet && (
          <div className="reminder-rule__fields">
            <div className="field">
              <label htmlFor="quiet-start">{t('ui.quietStart')}</label>
              <input id="quiet-start" type="time" value={quiet.start} onChange={(e) => TIME_RE.test(e.target.value) && actions.setPreferences({ quietHours: { ...quiet, start: e.target.value } })} />
            </div>
            <div className="field">
              <label htmlFor="quiet-end">{t('ui.quietEnd')}</label>
              <input id="quiet-end" type="time" value={quiet.end} onChange={(e) => TIME_RE.test(e.target.value) && actions.setPreferences({ quietHours: { ...quiet, end: e.target.value } })} />
            </div>
          </div>
        )}
      </fieldset>
    </Group>
  );
}

function DataSection() {
  const t = useT();
  const actions = useActions();
  const getData = useAppStore((s) => s);
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  function onExport() {
    const now = new Date();
    download(`astro-guru-data-${now.toISOString().slice(0, 10)}.json`, exportAppData(toAppData(getData), now), 'application/json');
  }

  async function onImport(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      actions.replaceAll(importAppData(await file.text()));
      setStatus({ kind: 'ok', text: t('ui.importSuccess') });
    } catch (err) {
      const reason =
        err instanceof ImportError
          ? t(err.code === 'not-json' ? 'ui.importNotJson' : err.code === 'not-astro-guru' ? 'ui.importNotAstroGuru' : 'ui.importInvalid')
          : String(err);
      setStatus({ kind: 'error', text: t('ui.importFailed', { reason }) });
    }
  }

  async function onConfirmDelete() {
    dialog.current?.close();
    await actions.resetAll();
    setStatus({ kind: 'ok', text: t('ui.deleted') });
  }

  return (
    <Group id="data" title={t('ui.yourData')}>
      <div className="group-list__row button-row">
        <Button onClick={onExport}>{t('ui.exportData')}</Button>
        <Button onClick={() => fileInput.current?.click()}>{t('ui.importData')}</Button>
        <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={onImport} aria-label={t('ui.importData')} />
      </div>
      <div className="group-list__row">
        <Button variant="danger" icon="delete" onClick={() => dialog.current?.showModal()}>
          {t('ui.deleteData')}
        </Button>
        <p role="status" className={status?.kind === 'error' ? 'data-status data-status--error' : 'data-status'}>
          {status?.text}
        </p>
      </div>
      <dialog ref={dialog} className="dialog" aria-labelledby="delete-title" aria-describedby="delete-desc">
        <h2 id="delete-title" className="t-section">
          {t('ui.deleteTitle')}
        </h2>
        <p id="delete-desc">{t('ui.deleteConfirm')}</p>
        <div className="button-row dialog__actions">
          <Button autoFocus onClick={() => dialog.current?.close()}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" onClick={() => void onConfirmDelete()}>
            {t('common.delete')}
          </Button>
        </div>
      </dialog>
    </Group>
  );
}
