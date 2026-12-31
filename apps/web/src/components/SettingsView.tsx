'use client';

import { useId, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode } from 'react';
import { exportAppData, ImportError, importAppData, type AppData, type AppState, type NotificationRule } from '@astro-guru/domain';
import { LOCALE_NAMES, SUPPORTED_LOCALES, isLocale } from '@astro-guru/i18n';
import { useActions, useAppStore } from '@/lib/store';
import { useT } from '@/lib/i18n';
import { PlacePicker } from './PlacePicker';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function RadioGroup<V extends string>({ legend, hint, name, value, options, onChange }: {
  legend: string;
  hint?: string;
  name: string;
  value: V;
  options: ReadonlyArray<{ value: V; label: string }>;
  onChange: (v: V) => void;
}) {
  const hintId = useId();
  return (
    <fieldset aria-describedby={hint ? hintId : undefined}>
      <legend>{legend}</legend>
      {hint && (
        <p id={hintId} className="field__hint">
          {hint}
        </p>
      )}
      {options.map((o) => (
        <label key={o.value} className="check">
          <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} />
          {o.label}
        </label>
      ))}
    </fieldset>
  );
}

function Section({ id, title, children, lede }: { id: string; title: string; lede?: string; children: ReactNode }) {
  return (
    <section className="card stack" aria-labelledby={`${id}-title`} id={id}>
      <h2 id={`${id}-title`}>{title}</h2>
      {lede && <p className="muted">{lede}</p>}
      {children}
    </section>
  );
}

export function toAppData(s: AppState): AppData {
  return {
    schemaVersion: s.schemaVersion,
    profiles: s.profiles,
    activeProfileId: s.activeProfileId,
    preferences: s.preferences,
    notificationRules: s.notificationRules,
  };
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

  if (!hydrated) return <div className="card skeleton" aria-busy="true">{t('common.loading')}</div>;

  return (
    <div className="stack">
      <div>
        <h1>{t('nav.settings')}</h1>
        <p className="lede">{t('ui.settingsLede')}</p>
      </div>

      <Section id="place" title={t('ui.defaultPlace')}>
        {prefs.place && (
          <p>
            {t('ui.currentPlace', {
              place: [prefs.place.name, prefs.place.region, prefs.place.countryCode].filter(Boolean).join(', '),
            })}
          </p>
        )}
        <PlacePicker onSelect={(place) => actions.setPreferences({ place })} />
      </Section>

      <Section id="display" title={t('ui.displaySection')}>
        <div className="field">
          <label htmlFor="language">{t('ui.language')}</label>
          <select id="language" value={prefs.language} onChange={(e) => isLocale(e.target.value) && actions.setPreferences({ language: e.target.value })}>
            {SUPPORTED_LOCALES.map((l) => (
              <option key={l} value={l} lang={l}>
                {LOCALE_NAMES[l]}
              </option>
            ))}
          </select>
        </div>
        <RadioGroup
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
        <RadioGroup
          legend={t('ui.timeFormat')}
          name="time-format"
          value={prefs.timeFormat}
          onChange={(timeFormat) => actions.setPreferences({ timeFormat })}
          options={[
            { value: '12h', label: t('ui.time12') },
            { value: '24h', label: t('ui.time24') },
          ]}
        />
      </Section>

      <Section id="calculation" title={t('ui.calculationSection')}>
        <RadioGroup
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
        <RadioGroup
          legend={t('ui.riseSetConvention')}
          name="rise-set"
          value={prefs.riseSet}
          onChange={(riseSet) => actions.setPreferences({ riseSet })}
          options={[
            { value: 'upper-limb-refracted', label: t('ui.riseSetUpper') },
            { value: 'center-unrefracted', label: t('ui.riseSetCenter') },
          ]}
        />
      </Section>

      <Reminders />
      <DataSection />
    </div>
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
    <Section id="reminders" title={t('ui.reminders')} lede={t('ui.remindersLede')}>
      {effective === 'unsupported' && <p className="notice">{t('ui.notificationsUnsupported')}</p>}
      {effective === 'denied' && <p className="notice">{t('ui.notificationsBlocked')}</p>}
      <ul className="stack plain-list">
        {rules.map((r) => {
          const label = ruleLabel(r);
          return (
            <li key={r.id}>
              <fieldset>
                <legend>{label}</legend>
                <label className="check">
                  <input type="checkbox" checked={r.enabled} disabled={effective === 'unsupported'} onChange={(e) => void setEnabled(r, e.target.checked)} />
                  {r.enabled ? t('common.on') : t('common.off')}
                </label>
                <div className="row">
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
      <fieldset>
        <legend>{t('ui.quietHoursLabel')}</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={quiet !== null}
            onChange={(e) => actions.setPreferences({ quietHours: e.target.checked ? { start: '22:00', end: '06:00' } : null })}
          />
          {quiet ? t('ui.quietHours', { start: quiet.start, end: quiet.end }) : t('common.off')}
        </label>
        {quiet && (
          <div className="row">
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
    </Section>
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
    <Section id="data" title={t('ui.yourData')}>
      <div className="row">
        <button type="button" className="button" onClick={onExport}>
          {t('ui.exportData')}
        </button>
        <button type="button" className="button" onClick={() => fileInput.current?.click()}>
          {t('ui.importData')}
        </button>
        <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={onImport} aria-label={t('ui.importData')} />
        <button type="button" className="button button--danger" onClick={() => dialog.current?.showModal()}>
          {t('ui.deleteData')}
        </button>
      </div>
      <p role="status" className={status?.kind === 'error' ? 'error-text' : undefined}>
        {status?.text}
      </p>
      <dialog ref={dialog} className="dialog" aria-labelledby="delete-title" aria-describedby="delete-desc">
        <h2 id="delete-title">{t('ui.deleteTitle')}</h2>
        <p id="delete-desc">{t('ui.deleteConfirm')}</p>
        <div className="row">
          <button type="button" className="button" autoFocus onClick={() => dialog.current?.close()}>
            {t('common.cancel')}
          </button>
          <button type="button" className="button button--danger" onClick={() => void onConfirmDelete()}>
            {t('common.delete')}
          </button>
        </div>
      </dialog>
    </Section>
  );
}
