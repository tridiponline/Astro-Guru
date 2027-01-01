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
import { Icon } from './icons';
import { PlacePicker } from './PlacePicker';
import { Badge, Button, buttonClass, Card, MethodPanel, Notice, NowBadge, PageHeader, PageSkeleton, Section, SegmentedControl } from './ui';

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

  if (!hydrated) return <PageSkeleton />;

  const active = profiles.find((p) => p.id === activeId) ?? profiles[0] ?? null;
  const editing = mode.kind === 'edit' ? profiles.find((p) => p.id === mode.id) : undefined;
  const showForm = mode.kind === 'add' || !!editing || profiles.length === 0;
  const viewing = profiles.length > 0 && !showForm && active;

  return (
    <>
      <PageHeader
        title={t('kundli.title')}
        lede={t('kundli.lede')}
        actions={
          viewing ? (
            <div className="profile-bar">
              {profiles.length > 1 && (
                <div className="field profile-bar__select">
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
              <div className="button-row">
                <Button icon="edit" onClick={() => setMode({ kind: 'edit', id: active.id })}>
                  {t('kundli.editProfile')}
                </Button>
                <Button icon="add" onClick={() => setMode({ kind: 'add' })}>
                  {t('kundli.addProfile')}
                </Button>
              </div>
            </div>
          ) : null
        }
      />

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

      <p className="muted t-body-sm kundli-disclaimer">{t('kundli.disclaimer')}</p>

      {viewing && (
        <div className="kundli-delete">
          <Button variant="danger" icon="delete" onClick={() => dialog.current?.showModal()}>
            {t('kundli.deleteProfile')}
          </Button>
          <dialog ref={dialog} className="dialog" aria-labelledby="delete-profile-title">
            <h2 id="delete-profile-title">{t('kundli.deleteProfileConfirm', { name: active.name })}</h2>
            <div className="button-row dialog__actions">
              <Button autoFocus onClick={() => dialog.current?.close()}>
                {t('common.cancel')}
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  dialog.current?.close();
                  actions.removeProfile(active.id);
                }}
              >
                {t('common.delete')}
              </Button>
            </div>
          </dialog>
        </div>
      )}
    </>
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
    <Card as="section" className="profile-form measure" aria-labelledby={titleId}>
      <h2 id={titleId}>{initial ? t('kundli.editProfile') : t('kundli.addProfile')}</h2>
      <Notice icon="privacy">{t('kundli.privacyNote')}</Notice>
      <form className="form-groups" onSubmit={submit} noValidate>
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
        </div>
        <div className="field profile-form__date">
          <label htmlFor="pf-date">{t('kundli.birthDate')}</label>
          <input id="pf-date" type="date" min="1800-01-01" max="2100-12-31" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <SegmentedControl
          legend={t('kundli.timeAccuracy')}
          name="pf-accuracy"
          value={accuracy}
          options={ACCURACIES.map((a) => ({ value: a, label: t(`kundli.accuracy.${a}`) }))}
          onChange={setAccuracy}
        />
        {accuracy !== 'unknown' && (
          <div className="field profile-form__date">
            <label htmlFor="pf-time">{t('kundli.birthTime')}</label>
            <input id="pf-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        )}
        <fieldset>
          <legend>{t('kundli.birthPlace')}</legend>
          <PlacePicker allowLocate={false} initialQuery={place ? placeText(place) : ''} onSelect={setPlace} />
        </fieldset>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="button-row">
          <Button type="submit" variant="primary">
            {t('kundli.saveProfile')}
          </Button>
          {canCancel && (
            <Button variant="tertiary" onClick={onCancel}>
              {t('common.cancel')}
            </Button>
          )}
        </div>
      </form>
    </Card>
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

  const motion = (retrograde: boolean) => (retrograde ? <Badge>{t('kundli.retrograde')}</Badge> : <span className="muted">{t('kundli.direct')}</span>);
  const L = {
    sign: t('kundli.sign'),
    degree: t('kundli.degree'),
    nakshatra: t('kundli.nakshatraPada'),
    house: t('kundli.house'),
    navamsa: t('kundli.navamsa'),
    lord: t('kundli.houseLord'),
    grahas: t('kundli.occupants'),
  };

  return (
    <>
      <Card as="section" className="kundli-summary" aria-labelledby="kundli-name">
        <h2 id="kundli-name">{profile.name}</h2>
        <p>
          {birth.time && birth.timeAccuracy !== 'unknown'
            ? t('kundli.bornAt', { date: formatDate(birth.date), time: formatClockTime(birth.time, locale, hour12).replace(/ /g, '\u00a0'), place: placeText(birth.place) })
            : t('kundli.bornOn', { date: formatDate(birth.date), place: placeText(birth.place) })}
        </p>
        <p className="muted t-body-sm">{t('kundli.offset', { offset: formatOffset(k.birth.utcOffsetMinutes) })}</p>
        {k.warnings.map((w) => (
          <Notice key={w} tone="attention">
            {t(`kundli.warning.${w}`)}
          </Notice>
        ))}
      </Card>

      <Card className="kundli-charts">
        <SegmentedControl
          className="kundli-charts__style"
          legend={t('kundli.chartStyle')}
          name="chart-style"
          value={chartStyle}
          options={CHART_STYLES.map((s) => ({ value: s, label: t(`kundli.chartStyleOption.${s}`) }))}
          onChange={(s) => setPreferences({ chartStyle: s })}
        />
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
        <Link href={`/companion?profile=${encodeURIComponent(profile.id)}`} className={buttonClass('tertiary', 'kundli-charts__ask')}>
          <Icon name="companion" />
          {t('companion.askAboutChart')}
        </Link>
      </Card>

      <Section id="positions" title={t('kundli.positions')} description={moonRange ? t('kundli.noonNote') : undefined}>
        <Card padding="flush">
          <div className="rtable-wrap">
            {/* Explicit roles keep table semantics when the rows are drawn as cards. */}
            <table className="rtable rtable--cards rtable--positions" role="table" aria-labelledby="positions-title">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">{t('kundli.graha')}</th>
                  <th scope="col" role="columnheader">{L.sign}</th>
                  <th scope="col" role="columnheader">{L.degree}</th>
                  <th scope="col" role="columnheader">{L.nakshatra}</th>
                  <th scope="col" role="columnheader">{L.house}</th>
                  <th scope="col" role="columnheader">{L.navamsa}</th>
                  <th scope="col" role="columnheader">{t('kundli.motion')}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {k.ascendant && (
                  <tr role="row">
                    <th scope="row" role="rowheader" data-col="graha">{t('kundli.ascendant')}</th>
                    <td role="cell" data-col="sign" data-label={L.sign}>{rashiName(k.ascendant.rashi)}</td>
                    <td role="cell" data-col="degree" data-label={L.degree} className="tabular">{k.ascendant.dms}</td>
                    <td role="cell" data-col="nakshatra" data-label={L.nakshatra}>
                      {t(`nakshatra.${k.ascendant.nakshatra}`)} ({k.ascendant.pada})
                    </td>
                    <td role="cell" data-col="house" data-label={L.house}>1</td>
                    <td role="cell" data-col="navamsa" data-label={L.navamsa}>{rashiName(k.ascendant.navamsa)}</td>
                    <td role="cell" data-col="motion" className="muted">—</td>
                  </tr>
                )}
                {k.grahas.map((g) =>
                  g.graha === 'moon' && moonRange ? (
                    <tr key={g.graha} role="row">
                      <th scope="row" role="rowheader" data-col="graha">{t(`graha.${g.graha}`)}</th>
                      <td role="cell" data-col="sign" data-label={L.sign}>{sequence(moonRange.rashis.map(rashiName))}</td>
                      <td role="cell" data-col="degree" data-label={L.degree}>—</td>
                      <td role="cell" data-col="nakshatra" data-label={L.nakshatra}>{sequence(moonRange.nakshatras.map((n) => t(`nakshatra.${n}`)))}</td>
                      <td role="cell" data-col="house" data-label={L.house}>—</td>
                      <td role="cell" data-col="navamsa" data-label={L.navamsa}>—</td>
                      <td role="cell" data-col="motion">{motion(false)}</td>
                    </tr>
                  ) : (
                    <tr key={g.graha} role="row">
                      <th scope="row" role="rowheader" data-col="graha">{t(`graha.${g.graha}`)}</th>
                      <td role="cell" data-col="sign" data-label={L.sign}>{rashiName(g.rashi)}</td>
                      <td role="cell" data-col="degree" data-label={L.degree} className="tabular">{g.dms}</td>
                      <td role="cell" data-col="nakshatra" data-label={L.nakshatra}>
                        {t(`nakshatra.${g.nakshatra}`)} ({g.pada})
                      </td>
                      <td role="cell" data-col="house" data-label={L.house}>{g.house ?? '—'}</td>
                      <td role="cell" data-col="navamsa" data-label={L.navamsa}>{rashiName(g.navamsa)}</td>
                      <td role="cell" data-col="motion">{motion(g.retrograde)}</td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </Section>

      <Section id="houses" title={`${t('kundli.housesHeading')}${k.ascendant ? '' : ` · ${t('kundli.chandraChart')}`}`}>
        <Card padding="flush">
          <div className="rtable-wrap">
            <table className="rtable rtable--cards rtable--houses" role="table" aria-labelledby="houses-title">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">{L.house}</th>
                  <th scope="col" role="columnheader">{L.sign}</th>
                  <th scope="col" role="columnheader">{L.lord}</th>
                  <th scope="col" role="columnheader">{L.grahas}</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {houses.map((h) => (
                  <tr key={h.number} role="row">
                    <th scope="row" role="rowheader" data-col="house">
                      <span className="house-number">{h.number}</span>
                    </th>
                    <td role="cell" data-col="sign" className="house-sign">{rashiName(h.rashi)}</td>
                    <td role="cell" data-col="lord" data-label={L.lord}>{t(`graha.${h.lord}`)}</td>
                    <td role="cell" data-col="grahas" data-label={L.grahas}>
                      {h.grahas.length ? h.grahas.map((g) => t(`graha.${g}`)).join(', ') : <span className="muted">{t('kundli.empty')}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </Section>

      {k.dasha && <DashaSection dasha={k.dasha} />}

      <MethodPanel
        summary={t('method.summary', { system: 'Lahiri', zone: birth.place.timeZone })}
        lines={[
          t('method.ayanamsa', { system: 'Lahiri', value: k.method.ayanamsa.dms }),
          t('kundli.methodNodes', { type: t(`kundli.nodeType.${k.method.nodes}`) }),
          t('kundli.methodHouses'),
          t('kundli.methodNavamsa'),
          t('kundli.methodDasha', { days: k.method.dasha.yearDays }),
          t('method.ephemeris', { name: k.method.ephemeris }),
          t('kundli.methodVerified'),
        ]}
        coords={`${birth.place.latitude.toFixed(4)}°, ${birth.place.longitude.toFixed(4)}° · ${birth.place.timeZone} · ${k.birth.utc}`}
      />
    </>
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
    <Section id="dasha" title={t('kundli.dashaHeading')} description={t('kundli.dashaLede')}>
      <p className="dasha__balance">
        {t('kundli.dashaBalance', {
          nakshatra: t(`nakshatra.${dasha.moonNakshatra}`),
          balance,
          lord: t(`graha.${dasha.mahadashas[0]!.lord}`),
        })}
      </p>
      <Card padding="flush">
        <ol className="row-list dasha-list">
          {dasha.mahadashas.map((m) => {
            const isNow = m === current;
            return (
              <li key={m.start}>
                <details open={isNow} className="disclosure dasha">
                  <summary className="disclosure__summary">
                    <span className="dasha__heading">
                      <span className="dasha__lord">{t(`graha.${m.lord}`)}</span>
                      <span className="dasha__range">
                        <span className="dasha__sep">{' · '}</span>
                        {t('common.range', { start: day(m.start), end: day(m.end) })}
                      </span>
                      {isNow && <NowBadge label={t('kundli.current')} />}
                    </span>
                    <Icon name="chevronDown" className="disclosure__chevron" />
                  </summary>
                  <div className="disclosure__body dasha__body">
                    <div className="rtable-wrap">
                      {/* Explicit roles keep table semantics in list mode. */}
                      <table className="rtable rtable--list rtable--dasha" role="table">
                        <caption className="visually-hidden">{t('kundli.antardashas', { lord: t(`graha.${m.lord}`) })}</caption>
                        <thead role="rowgroup">
                          <tr role="row">
                            <th scope="col" role="columnheader">{t('kundli.graha')}</th>
                            <th scope="col" role="columnheader">{t('kundli.from')}</th>
                            <th scope="col" role="columnheader">{t('kundli.until')}</th>
                          </tr>
                        </thead>
                        <tbody role="rowgroup">
                          {m.antardashas!.map((a) => (
                            <tr key={a.start} role="row" className={a === currentSub ? 'is-now' : undefined}>
                              <th scope="row" role="rowheader" data-col="name">
                                {t(`graha.${a.lord}`)}
                                {a === currentSub && <NowBadge label={t('kundli.current')} />}
                              </th>
                              <td role="cell" data-col="from" data-label={t('kundli.from')} className="tabular">
                                {day(a.start)}
                              </td>
                              <td role="cell" data-col="until" data-label={t('kundli.until')} className="tabular">
                                {day(a.end)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      </Card>
    </Section>
  );
}
