'use client';

import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { computeKundli, type Kundli, type NodeType } from '@astro-guru/astrology-engine';
import {
  BirthDetailsSchema,
  CHART_STYLES,
  currentPeriod,
  kundliInputFor,
  type BirthDetails,
  type Place,
  type Profile,
} from '@astro-guru/domain';
import { useActions, useAppStore } from '@/lib/store';
import { formatClockTime } from '@astro-guru/i18n';
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useNow } from '@/lib/useNow';
import { ChartSvg } from './ChartSvg';
import { PlacePicker } from './PlacePicker';

const RELATIONS = ['self', 'family', 'friend', 'other'] as const;
/** Same short form as the Today screen (the full catalog formatter would pull the city catalog in). */
const placeText = (p: Place) => [p.name, p.region].filter(Boolean).join(', ');
const ACCURACIES = ['exact', 'approximate', 'unknown'] as const;

type Mode = { kind: 'view' } | { kind: 'add' } | { kind: 'edit'; id: string };

export function KundliView() {
  const t = useT();
  const hydrated = useAppStore((s) => s.hydrated);
  const profiles = useAppStore((s) => s.profiles);
  const activeId = useAppStore((s) => s.activeProfileId);
  const actions = useActions();
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const dialog = useRef<HTMLDialogElement>(null);

  if (!hydrated) return <div className="card skeleton" aria-busy="true">{t('common.loading')}</div>;

  const active = profiles.find((p) => p.id === activeId) ?? profiles[0] ?? null;
  const editing = mode.kind === 'edit' ? profiles.find((p) => p.id === mode.id) : undefined;
  const showForm = mode.kind === 'add' || !!editing || profiles.length === 0;

  return (
    <div className="stack">
      <div>
        <h1>{t('kundli.title')}</h1>
        <p className="lede">{t('kundli.lede')}</p>
      </div>

      {profiles.length > 0 && !showForm && active && (
        <section className="card stack" aria-labelledby="profiles-title">
          <h2 id="profiles-title" className="visually-hidden">
            {t('kundli.profilesHeading')}
          </h2>
          <div className="row">
            {profiles.length > 1 && (
              <div className="field field--inline">
                <label htmlFor="kundli-profile">{t('kundli.chartFor')}</label>
                <select id="kundli-profile" value={active.id} onChange={(e) => actions.setActiveProfile(e.target.value)}>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button type="button" className="button" onClick={() => setMode({ kind: 'add' })}>
              {t('kundli.addProfile')}
            </button>
            <button type="button" className="button" onClick={() => setMode({ kind: 'edit', id: active.id })}>
              {t('kundli.editProfile')}
            </button>
            <button type="button" className="button button--danger" onClick={() => dialog.current?.showModal()}>
              {t('kundli.deleteProfile')}
            </button>
          </div>
          <dialog ref={dialog} className="dialog" aria-labelledby="delete-profile-title">
            <h2 id="delete-profile-title">{t('kundli.deleteProfileConfirm', { name: active.name })}</h2>
            <div className="row">
              <button type="button" className="button" autoFocus onClick={() => dialog.current?.close()}>
                {t('common.cancel')}
              </button>
              <button
                type="button"
                className="button button--danger"
                onClick={() => {
                  dialog.current?.close();
                  actions.removeProfile(active.id);
                }}
              >
                {t('common.delete')}
              </button>
            </div>
          </dialog>
        </section>
      )}

      {showForm ? (
        <ProfileForm
          key={editing?.id ?? 'new'}
          initial={editing}
          canCancel={profiles.length > 0}
          onCancel={() => setMode({ kind: 'view' })}
          onSave={(values) => {
            if (editing) actions.updateProfile(editing.id, values);
            else actions.setActiveProfile(actions.addProfile(values).id);
            setMode({ kind: 'view' });
          }}
        />
      ) : active?.birth ? (
        <KundliChart key={active.id} profile={active} birth={active.birth} />
      ) : null}

      <p className="muted">{t('kundli.disclaimer')}</p>
    </div>
  );
}

function ProfileForm({
  initial,
  canCancel,
  onSave,
  onCancel,
}: {
  initial?: Profile;
  canCancel: boolean;
  onSave: (values: { name: string; relation: Profile['relation']; birth: BirthDetails }) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const [name, setName] = useState(initial?.name ?? '');
  const [relation, setRelation] = useState<Profile['relation']>(initial?.relation ?? 'self');
  const [date, setDate] = useState(initial?.birth?.date ?? '');
  const [accuracy, setAccuracy] = useState<BirthDetails['timeAccuracy']>(initial?.birth?.timeAccuracy ?? 'exact');
  const [time, setTime] = useState(initial?.birth?.time?.slice(0, 5) ?? '');
  const [place, setPlace] = useState<Place | null>(initial?.birth?.place ?? null);
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const birth = BirthDetailsSchema.safeParse({ date, time: accuracy === 'unknown' ? null : time, timeAccuracy: accuracy, place });
    if (!name.trim() || !birth.success) {
      setError(t('kundli.missingFields'));
      return;
    }
    onSave({ name: name.trim(), relation, birth: birth.data });
  }

  return (
    <section className="card" aria-labelledby={titleId}>
      <h2 id={titleId}>{initial ? t('kundli.editProfile') : t('kundli.addProfile')}</h2>
      <p className="muted">{t('kundli.privacyNote')}</p>
      <form className="stack" onSubmit={submit} noValidate>
        <div className="fields">
          <div className="field">
            <label htmlFor="pf-name">{t('kundli.name')}</label>
            <input id="pf-name" type="text" value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="pf-relation">{t('kundli.relation')}</label>
            <select id="pf-relation" value={relation} onChange={(e) => setRelation(e.target.value as Profile['relation'])}>
              {RELATIONS.map((r) => (
                <option key={r} value={r}>
                  {t(`kundli.relationOption.${r}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="pf-date">{t('kundli.birthDate')}</label>
            <input id="pf-date" type="date" min="1800-01-01" max="2100-12-31" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <fieldset>
          <legend>{t('kundli.timeAccuracy')}</legend>
          {ACCURACIES.map((a) => (
            <label key={a} className="check">
              <input type="radio" name="pf-accuracy" checked={accuracy === a} onChange={() => setAccuracy(a)} />
              {t(`kundli.accuracy.${a}`)}
            </label>
          ))}
          {accuracy !== 'unknown' && (
            <div className="field">
              <label htmlFor="pf-time">{t('kundli.birthTime')}</label>
              <input id="pf-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          )}
        </fieldset>
        <fieldset>
          <legend>{t('kundli.birthPlace')}</legend>
          <PlacePicker allowLocate={false} initialQuery={place ? placeText(place) : ''} onSelect={setPlace} />
        </fieldset>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <div className="row">
          <button type="submit" className="button button--primary">
            {t('kundli.saveProfile')}
          </button>
          {canCancel && (
            <button type="button" className="button" onClick={onCancel}>
              {t('common.cancel')}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function useKundli(birth: BirthDetails, nodeType: NodeType) {
  return useMemo(() => computeKundli(kundliInputFor(birth, { nodeType })), [birth, nodeType]);
}

function formatOffset(minutes: number): string {
  const sign = minutes < 0 ? '−' : '+';
  const m = Math.abs(minutes);
  return `${sign}${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function KundliChart({ profile, birth }: { profile: Profile; birth: BirthDetails }) {
  const t = useT();
  const formatDate = useDateFormatter();
  const locale = useLocale();
  const hour12 = useAppStore((s) => s.preferences.timeFormat === '12h');
  const nodeType = useAppStore((s) => s.preferences.nodeType);
  const chartStyle = useAppStore((s) => s.preferences.chartStyle);
  const setPreferences = useAppStore((s) => s.actions.setPreferences);
  const k = useKundli(birth, nodeType);
  const d1 = k.grahas.map((g) => ({ graha: g.graha, rashi: g.rashi, retrograde: g.retrograde }));
  const d9 = k.grahas.map((g) => ({ graha: g.graha, rashi: g.navamsa, retrograde: g.retrograde }));
  const houses = k.houses ?? k.chandra.houses;
  const rashiName = (r: string) => t(`rashi.${r}`);
  // Without a birth time the Moon (about 13° a day) is shown as its range over the day, not its noon position.
  const moonRange = k.moonDayRange;
  const sequence = (items: string[]) => items.join(' → ');

  return (
    <div className="stack">
      <section className="card stack" aria-labelledby="kundli-name">
        <h2 id="kundli-name">{profile.name}</h2>
        <p>
          {birth.time && birth.timeAccuracy !== 'unknown'
            ? t('kundli.bornAt', { date: formatDate(birth.date), time: formatClockTime(birth.time, locale, hour12), place: placeText(birth.place) })
            : t('kundli.bornOn', { date: formatDate(birth.date), place: placeText(birth.place) })}
        </p>
        <p className="muted">{t('kundli.offset', { offset: formatOffset(k.birth.utcOffsetMinutes) })}</p>
        {k.warnings.length > 0 && (
          <ul className="notice plain-list stack">
            {k.warnings.map((w) => (
              <li key={w}>{t(`kundli.warning.${w}`)}</li>
            ))}
          </ul>
        )}
        <fieldset>
          <legend>{t('kundli.chartStyle')}</legend>
          <div className="row">
            {CHART_STYLES.map((s) => (
              <label key={s} className="check">
                <input type="radio" name="chart-style" checked={chartStyle === s} onChange={() => setPreferences({ chartStyle: s })} />
                {t(`kundli.chartStyleOption.${s}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="charts">
          {k.ascendant ? (
            <>
              <ChartSvg style={chartStyle} firstRashi={k.ascendant.rashi} placements={d1} title={t('kundli.rashiChart')} markFirstHouse />
              <ChartSvg style={chartStyle} firstRashi={k.ascendant.navamsa} placements={d9} title={t('kundli.navamsaChart')} markFirstHouse />
            </>
          ) : (
            <ChartSvg style={chartStyle} firstRashi={k.chandra.rashi} placements={d1} title={t('kundli.chandraChart')} markFirstHouse={false} />
          )}
        </div>
        {!k.ascendant && <p>{t('kundli.noTime')}</p>}
        {moonRange && (
          <p>
            {t('kundli.moonRange', {
              nakshatras: sequence(moonRange.nakshatras.map((n) => t(`nakshatra.${n}`))),
              rashis: sequence(moonRange.rashis.map(rashiName)),
            })}
          </p>
        )}
        <p>
          <Link href={`/companion?profile=${encodeURIComponent(profile.id)}`}>{t('companion.askAboutChart')}</Link>
        </p>
      </section>

      <section className="card" aria-labelledby="positions-title">
        <h2 id="positions-title">{t('kundli.positions')}</h2>
        {moonRange && <p className="muted">{t('kundli.noonNote')}</p>}
        {/* Wide on phones: the scrolling wrapper is a named region keyboard users can focus and scroll. */}
        <div className="table-wrap" role="region" aria-labelledby="positions-title" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">{t('kundli.graha')}</th>
                <th scope="col">{t('kundli.sign')}</th>
                <th scope="col">{t('kundli.degree')}</th>
                <th scope="col">{t('kundli.nakshatraPada')}</th>
                <th scope="col">{t('kundli.house')}</th>
                <th scope="col">{t('kundli.navamsa')}</th>
                <th scope="col">{t('kundli.motion')}</th>
              </tr>
            </thead>
            <tbody>
              {k.ascendant && (
                <tr>
                  <th scope="row">{t('kundli.ascendant')}</th>
                  <td>{rashiName(k.ascendant.rashi)}</td>
                  <td className="span-time">{k.ascendant.dms}</td>
                  <td>
                    {t(`nakshatra.${k.ascendant.nakshatra}`)} ({k.ascendant.pada})
                  </td>
                  <td>1</td>
                  <td>{rashiName(k.ascendant.navamsa)}</td>
                  <td>—</td>
                </tr>
              )}
              {k.grahas.map((g) =>
                g.graha === 'moon' && moonRange ? (
                  <tr key={g.graha}>
                    <th scope="row">{t(`graha.${g.graha}`)}</th>
                    <td>{sequence(moonRange.rashis.map(rashiName))}</td>
                    <td>—</td>
                    <td>{sequence(moonRange.nakshatras.map((n) => t(`nakshatra.${n}`)))}</td>
                    <td>—</td>
                    <td>—</td>
                    <td>{t('kundli.direct')}</td>
                  </tr>
                ) : (
                  <tr key={g.graha}>
                    <th scope="row">{t(`graha.${g.graha}`)}</th>
                    <td>{rashiName(g.rashi)}</td>
                    <td className="span-time">{g.dms}</td>
                    <td>
                      {t(`nakshatra.${g.nakshatra}`)} ({g.pada})
                    </td>
                    <td>{g.house ?? '—'}</td>
                    <td>{rashiName(g.navamsa)}</td>
                    <td>{g.retrograde ? t('kundli.retrograde') : t('kundli.direct')}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-labelledby="houses-title">
        <h2 id="houses-title">
          {t('kundli.housesHeading')}
          {!k.ascendant && ` · ${t('kundli.chandraChart')}`}
        </h2>
        <div className="table-wrap" role="region" aria-labelledby="houses-title" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">{t('kundli.house')}</th>
                <th scope="col">{t('kundli.sign')}</th>
                <th scope="col">{t('kundli.houseLord')}</th>
                <th scope="col">{t('kundli.occupants')}</th>
              </tr>
            </thead>
            <tbody>
              {houses.map((h) => (
                <tr key={h.number}>
                  <th scope="row">{h.number}</th>
                  <td>{rashiName(h.rashi)}</td>
                  <td>{t(`graha.${h.lord}`)}</td>
                  <td>{h.grahas.length ? h.grahas.map((g) => t(`graha.${g}`)).join(', ') : t('kundli.empty')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {k.dasha && <DashaSection dasha={k.dasha} />}

      <section className="card">
        <details>
          <summary>{t('common.showMethod')}</summary>
          <ul>
            <li>{t('method.ayanamsa', { system: 'Lahiri', value: k.method.ayanamsa.dms })}</li>
            <li>{t('kundli.methodNodes', { type: t(`kundli.nodeType.${k.method.nodes}`) })}</li>
            <li>{t('kundli.methodHouses')}</li>
            <li>{t('kundli.methodNavamsa')}</li>
            <li>{t('kundli.methodDasha', { days: k.method.dasha.yearDays })}</li>
            <li>{t('method.ephemeris', { name: k.method.ephemeris })}</li>
            <li>{t('kundli.methodVerified')}</li>
          </ul>
          <p className="muted">
            {birth.place.latitude.toFixed(4)}°, {birth.place.longitude.toFixed(4)}° · {birth.place.timeZone} · {k.birth.utc}
          </p>
        </details>
      </section>
    </div>
  );
}

function DashaSection({ dasha }: { dasha: NonNullable<Kundli['dasha']> }) {
  const t = useT();
  const formatDate = useDateFormatter();
  const nowMs = useNow();
  const current = nowMs === null ? null : currentPeriod(dasha.mahadashas, nowMs);
  const currentSub = current && nowMs !== null ? currentPeriod(current.antardashas ?? [], nowMs) : null;
  const totalMonths = Math.round(dasha.balanceYears * 12);
  const balance = t('kundli.yearsMonths', { years: Math.floor(totalMonths / 12), months: totalMonths % 12 });
  const day = (iso: string) => formatDate(iso.slice(0, 10), 'medium');

  return (
    <section className="card stack" aria-labelledby="dasha-title">
      <h2 id="dasha-title">{t('kundli.dashaHeading')}</h2>
      <p className="muted">{t('kundli.dashaLede')}</p>
      <p>
        {t('kundli.dashaBalance', {
          nakshatra: t(`nakshatra.${dasha.moonNakshatra}`),
          balance,
          lord: t(`graha.${dasha.mahadashas[0]!.lord}`),
        })}
      </p>
      <ol className="plain-list stack">
        {dasha.mahadashas.map((m) => {
          const isNow = m === current;
          return (
            <li key={m.start}>
              <details open={isNow} className="disclosure">
                <summary>
                  <span>
                    {t(`graha.${m.lord}`)} · {t('common.range', { start: day(m.start), end: day(m.end) })}
                  </span>
                  {isNow && <span className="badge badge--now">{t('kundli.current')}</span>}
                </summary>
                <div className="table-wrap">
                  <table>
                    <caption className="visually-hidden">{t('kundli.antardashas', { lord: t(`graha.${m.lord}`) })}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{t('kundli.graha')}</th>
                        <th scope="col">{t('kundli.from')}</th>
                        <th scope="col">{t('kundli.until')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.antardashas!.map((a) => (
                        <tr key={a.start} className={a === currentSub ? 'is-now' : undefined}>
                          <th scope="row">
                            {t(`graha.${a.lord}`)}
                            {a === currentSub && <span className="badge badge--now">{t('kundli.current')}</span>}
                          </th>
                          <td className="span-time">{day(a.start)}</td>
                          <td className="span-time">{day(a.end)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
