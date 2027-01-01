import { useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { computeKundli, type Kundli, type NodeType } from '@astro-guru/astrology-engine';
import { BirthDetailsSchema, CHART_STYLES, currentPeriod, kundliInputFor, type BirthDetails, type Place, type Profile } from '@astro-guru/domain';
import { formatClockTime } from '@astro-guru/i18n';
import { useRouter } from 'expo-router';
import { TextField } from '@/components/fields';
import { KundliChart } from '@/components/KundliChart';
import { PlacePicker } from '@/components/PlacePicker';
import {
  AppText,
  Button,
  Card,
  Choice,
  Disclosure,
  headingProps,
  MethodPanel,
  Notice,
  NowBadge,
  PageHeader,
  PlainBadge,
  Rows,
  Screen,
  ScreenSkeleton,
  Section,
  SegmentedControl,
} from '@/components/ui';
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useActions, useAppStore } from '@/lib/store';
import { radius, space, useColors } from '@/lib/theme';
import { useNow } from '@/lib/useNow';

const RELATIONS = ['self', 'family', 'friend', 'other'] as const;
const ACCURACIES = ['exact', 'approximate', 'unknown'] as const;
/** Short place text without loading the city catalog. */
const placeText = (p: Place) => [p.name, p.region].filter(Boolean).join(', ');
const sequence = (items: string[]) => items.join(' → ');

type Mode = { kind: 'view' } | { kind: 'add' } | { kind: 'edit'; id: string };

export default function KundliScreen() {
  const t = useT();
  const hydrated = useAppStore((s) => s.hydrated);
  const profiles = useAppStore((s) => s.profiles);
  const activeId = useAppStore((s) => s.activeProfileId);
  const actions = useActions();
  const [mode, setMode] = useState<Mode>({ kind: 'view' });
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Every branch passes the ref: react-native-web only attaches a ScrollView's ref when it mounts.
  const scrollRef = useRef<ScrollViewInstance>(null);

  if (!hydrated) {
    return (
      <Screen scrollRef={scrollRef}>
        <ScreenSkeleton />
      </Screen>
    );
  }

  const active = profiles.find((p) => p.id === activeId) ?? profiles[0] ?? null;
  const editing = mode.kind === 'edit' ? profiles.find((p) => p.id === mode.id) : undefined;
  const showForm = mode.kind === 'add' || !!editing || profiles.length === 0;
  const show = (next: Mode) => {
    setConfirmDelete(false);
    setMode(next);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };
  const viewing = profiles.length > 0 && !showForm && active;

  return (
    <Screen scrollRef={scrollRef}>
      <PageHeader
        title={t('kundli.title')}
        lede={t('kundli.lede')}
        actions={
          viewing ? (
            <View style={{ gap: space[4] }}>
              {profiles.length > 1 && (
                <Choice
                  label={t('kundli.chartFor')}
                  value={active.id}
                  options={profiles.map((p) => ({ value: p.id, label: p.name }))}
                  onChange={(id) => {
                    setConfirmDelete(false);
                    actions.setActiveProfile(id);
                  }}
                />
              )}
              <View style={styles.row}>
                <Button label={t('kundli.editProfile')} icon="edit" onPress={() => show({ kind: 'edit', id: active.id })} />
                <Button label={t('kundli.addProfile')} icon="add" onPress={() => show({ kind: 'add' })} />
              </View>
            </View>
          ) : undefined
        }
      />

      {showForm ? (
        <ProfileForm
          key={editing?.id ?? 'new'}
          initial={editing}
          canCancel={profiles.length > 0}
          onCancel={() => show({ kind: 'view' })}
          onSave={(values) => {
            if (editing) actions.updateProfile(editing.id, values);
            else actions.setActiveProfile(actions.addProfile(values).id);
            show({ kind: 'view' });
          }}
        />
      ) : active?.birth ? (
        <ChartDetails key={active.id} profile={active} birth={active.birth} />
      ) : null}

      <AppText variant="bodySm" tone="muted">
        {t('kundli.disclaimer')}
      </AppText>

      {viewing ? (
        <View style={{ gap: space[3] }}>
          <Button label={t('kundli.deleteProfile')} variant="danger" icon="delete" onPress={() => setConfirmDelete(true)} style={{ alignSelf: 'flex-start' }} />
          {confirmDelete && (
            <Card variant="quiet">
              <View accessibilityLiveRegion="polite">
                <AppText variant="body">{t('kundli.deleteProfileConfirm', { name: active.name })}</AppText>
              </View>
              <View style={styles.row}>
                <Button label={t('common.cancel')} onPress={() => setConfirmDelete(false)} />
                <Button
                  label={t('common.delete')}
                  variant="danger"
                  onPress={() => {
                    setConfirmDelete(false);
                    actions.removeProfile(active.id);
                  }}
                />
              </View>
            </Card>
          )}
        </View>
      ) : null}
    </Screen>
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
  const [name, setName] = useState(initial?.name ?? '');
  const [relation, setRelation] = useState<Profile['relation']>(initial?.relation ?? 'self');
  const [date, setDate] = useState(initial?.birth?.date ?? '');
  const [accuracy, setAccuracy] = useState<BirthDetails['timeAccuracy']>(initial?.birth?.timeAccuracy ?? 'exact');
  const [time, setTime] = useState(initial?.birth?.time?.slice(0, 5) ?? '');
  const [place, setPlace] = useState<Place | null>(initial?.birth?.place ?? null);
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const birth = BirthDetailsSchema.safeParse({ date: date.trim(), time: accuracy === 'unknown' ? null : time.trim(), timeAccuracy: accuracy, place });
    if (!name.trim() || !birth.success) {
      setError(t('kundli.missingFields'));
      return;
    }
    onSave({ name: name.trim(), relation, birth: birth.data });
  }

  return (
    <Card>
      <AppText variant="section" {...headingProps(2)}>
        {initial ? t('kundli.editProfile') : t('kundli.addProfile')}
      </AppText>
      <Notice icon="privacy">{t('kundli.privacyNote')}</Notice>
      <View style={styles.fields}>
        <TextField label={t('kundli.name')} value={name} onChange={setName} maxLength={80} autoCapitalize="words" autoCorrect={false} />
        <SegmentedControl
          legend={t('kundli.relation')}
          value={relation}
          options={RELATIONS.map((r) => ({ value: r, label: t(`kundli.relationOption.${r}`) }))}
          compact
          onChange={setRelation}
        />
        <TextField
          label={t('kundli.birthDate')}
          hint={t('kundli.dateHint')}
          value={date}
          onChange={setDate}
          placeholder="YYYY-MM-DD"
          maxLength={10}
          keyboardType="numbers-and-punctuation"
          autoCorrect={false}
        />
        <SegmentedControl
          legend={t('kundli.timeAccuracy')}
          value={accuracy}
          options={ACCURACIES.map((a) => ({ value: a, label: t(`kundli.accuracy.${a}`) }))}
          onChange={setAccuracy}
        />
        {accuracy !== 'unknown' && (
          <TextField
            label={t('kundli.birthTime')}
            hint={t('kundli.timeHint')}
            value={time}
            onChange={setTime}
            placeholder="HH:MM"
            maxLength={5}
            keyboardType="numbers-and-punctuation"
            autoCorrect={false}
          />
        )}
        <View style={{ gap: space[2] }}>
          <AppText variant="label">{t('kundli.birthPlace')}</AppText>
          <PlacePicker allowLocate={false} initialQuery={place ? placeText(place) : ''} onSelect={setPlace} />
        </View>
      </View>
      {error ? <Notice tone="error">{error}</Notice> : null}
      <View style={styles.row}>
        <Button label={t('kundli.saveProfile')} variant="primary" onPress={submit} />
        {canCancel ? <Button label={t('common.cancel')} variant="tertiary" onPress={onCancel} /> : null}
      </View>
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

function ChartDetails({ profile, birth }: { profile: Profile; birth: BirthDetails }) {
  const t = useT();
  const locale = useLocale();
  const formatDate = useDateFormatter();
  const hour12 = useAppStore((s) => s.preferences.timeFormat === '12h');
  const nodeType = useAppStore((s) => s.preferences.nodeType);
  const chartStyle = useAppStore((s) => s.preferences.chartStyle);
  const setPreferences = useActions().setPreferences;
  const router = useRouter();
  const k = useKundli(birth, nodeType);
  const d1 = k.grahas.map((g) => ({ graha: g.graha, rashi: g.rashi, retrograde: g.retrograde }));
  const d9 = k.grahas.map((g) => ({ graha: g.graha, rashi: g.navamsa, retrograde: g.retrograde }));
  const houses = k.houses ?? k.chandra.houses;
  const rashiName = (r: string) => t(`rashi.${r}`);
  // Without a birth time the Moon (about 13° a day) is shown as its range over the day, not its noon position.
  const moonRange = k.moonDayRange;

  return (
    <>
      <Card>
        <AppText variant="section" {...headingProps(2)}>
          {profile.name}
        </AppText>
        <AppText variant="body">
          {birth.time && birth.timeAccuracy !== 'unknown'
            ? t('kundli.bornAt', { date: formatDate(birth.date), time: formatClockTime(birth.time, locale, hour12), place: placeText(birth.place) })
            : t('kundli.bornOn', { date: formatDate(birth.date), place: placeText(birth.place) })}
        </AppText>
        <AppText variant="bodySm" tone="muted">
          {t('kundli.offset', { offset: formatOffset(k.birth.utcOffsetMinutes) })}
        </AppText>
        {k.warnings.map((w) => (
          <Notice key={w} tone="attention">
            {t(`kundli.warning.${w}`)}
          </Notice>
        ))}
      </Card>

      <View style={{ gap: space[5] }}>
        <SegmentedControl
          legend={t('kundli.chartStyle')}
          value={chartStyle}
          options={CHART_STYLES.map((s) => ({ value: s, label: t(`kundli.chartStyleOption.${s}`) }))}
          onChange={(s) => setPreferences({ chartStyle: s })}
        />
        {k.ascendant ? (
          <>
            <KundliChart style={chartStyle} firstRashi={k.ascendant.rashi} placements={d1} title={t('kundli.rashiChart')} markFirstHouse />
            <KundliChart style={chartStyle} firstRashi={k.ascendant.navamsa} placements={d9} title={t('kundli.navamsaChart')} markFirstHouse />
          </>
        ) : (
          <>
            <KundliChart style={chartStyle} firstRashi={k.chandra.rashi} placements={d1} title={t('kundli.chandraChart')} markFirstHouse={false} />
            <AppText variant="body">{t('kundli.noTime')}</AppText>
          </>
        )}
        {moonRange ? (
          <AppText variant="body">
            {t('kundli.moonRange', {
              nakshatras: sequence(moonRange.nakshatras.map((n) => t(`nakshatra.${n}`))),
              rashis: sequence(moonRange.rashis.map(rashiName)),
            })}
          </AppText>
        ) : null}
        <Button
          label={t('companion.askAboutChart')}
          variant="tertiary"
          icon="companion"
          accessibilityRole="link"
          onPress={() => router.navigate({ pathname: '/companion', params: { profile: profile.id } })}
        />
      </View>

      <Section title={t('kundli.positions')} description={moonRange ? t('kundli.noonNote') : undefined}>
        <Card padding="flush">
          <Rows>
            {k.ascendant ? (
              <Row
                key="lagna"
                title={t('kundli.ascendant')}
                lines={[
                  `${rashiName(k.ascendant.rashi)} · ${k.ascendant.dms}`,
                  `${t(`nakshatra.${k.ascendant.nakshatra}`)} (${k.ascendant.pada}) · ${t('kundli.houseN', { n: 1 })} · ${t('kundli.navamsa')}: ${rashiName(k.ascendant.navamsa)}`,
                ]}
              />
            ) : null}
            {k.grahas.map((g) =>
              g.graha === 'moon' && moonRange ? (
                <Row
                  key={g.graha}
                  title={t(`graha.${g.graha}`)}
                  lines={[sequence(moonRange.rashis.map(rashiName)), sequence(moonRange.nakshatras.map((n) => t(`nakshatra.${n}`)))]}
                />
              ) : (
                <Row
                  key={g.graha}
                  title={t(`graha.${g.graha}`)}
                  badge={g.retrograde ? <PlainBadge>{t('kundli.retrograde')}</PlainBadge> : undefined}
                  lines={[
                    `${rashiName(g.rashi)} · ${g.dms}`,
                    [
                      `${t(`nakshatra.${g.nakshatra}`)} (${g.pada})`,
                      g.house !== null ? t('kundli.houseN', { n: g.house }) : null,
                      `${t('kundli.navamsa')}: ${rashiName(g.navamsa)}`,
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  ]}
                />
              ),
            )}
          </Rows>
        </Card>
      </Section>

      <Section title={k.ascendant ? t('kundli.housesHeading') : `${t('kundli.housesHeading')} · ${t('kundli.chandraChart')}`}>
        <Card padding="flush">
          <Rows>
            {houses.map((h) => (
              <HouseRow
                key={h.number}
                n={h.number}
                label={t('kundli.houseN', { n: h.number })}
                sign={rashiName(h.rashi)}
                lord={t(`graha.${h.lord}`)}
                grahas={h.grahas.length ? h.grahas.map((g) => t(`graha.${g}`)).join(', ') : null}
              />
            ))}
          </Rows>
        </Card>
      </Section>

      {k.dasha ? <Dasha dasha={k.dasha} /> : null}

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
        onAbout={() => router.push('/about')}
      />
    </>
  );
}

/** One position: graha and badge, then sign · degree, then nakshatra · house · navamsa. */
function Row({ title, lines, highlight, badge }: { title: string; lines: string[]; highlight?: boolean; badge?: ReactNode }) {
  const c = useColors();
  return (
    <View style={[styles.item, highlight && { backgroundColor: c.accentSoft, borderLeftWidth: 3, borderLeftColor: c.accent, paddingLeft: space[5] - 3 }]}>
      <View style={styles.titleRow}>
        <AppText variant="body" weight={600} tone={highlight ? 'onAccentSoft' : 'default'} style={{ flexShrink: 1 }}>
          {title}
        </AppText>
        {badge}
      </View>
      {lines.map((l, i) => (
        <AppText key={i} variant={i === 0 ? 'data' : 'bodySm'} tone={highlight ? 'onAccentSoft' : i === 0 ? 'default' : 'muted'}>
          {l}
        </AppText>
      ))}
    </View>
  );
}

function HouseRow({ n, label, sign, lord, grahas }: { n: number; label: string; sign: string; lord: string; grahas: string | null }) {
  const t = useT();
  const c = useColors();
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${sign}, ${t('kundli.houseLord')}: ${lord}, ${t('kundli.occupants')}: ${grahas ?? t('kundli.empty')}`}
      style={styles.house}
    >
      <View style={[styles.houseNumber, { backgroundColor: c.surfaceSunken }]}>
        <AppText variant="data" weight={600}>
          {String(n)}
        </AppText>
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="body" weight={600}>
          {sign}
        </AppText>
        <AppText variant="bodySm" tone="muted">
          {`${t('kundli.houseLord')}: `}
          <AppText variant="bodySm">{lord}</AppText>
        </AppText>
        <AppText variant="bodySm" tone="muted">
          {`${t('kundli.occupants')}: `}
          <AppText variant="bodySm" tone={grahas ? 'default' : 'muted'}>
            {grahas ?? t('kundli.empty')}
          </AppText>
        </AppText>
      </View>
    </View>
  );
}

function Dasha({ dasha }: { dasha: NonNullable<Kundli['dasha']> }) {
  const t = useT();
  const formatDate = useDateFormatter();
  const nowMs = useNow();
  const current = currentPeriod(dasha.mahadashas, nowMs);
  const currentSub = current ? currentPeriod(current.antardashas ?? [], nowMs) : null;
  const totalMonths = Math.round(dasha.balanceYears * 12);
  const balance = t('kundli.yearsMonths', { years: Math.floor(totalMonths / 12), months: totalMonths % 12 });
  const day = (iso: string) => formatDate(iso.slice(0, 10), 'medium');
  const range = (start: string, end: string) => t('common.range', { start: day(start), end: day(end) });

  return (
    <Section title={t('kundli.dashaHeading')} description={t('kundli.dashaLede')}>
      <AppText variant="body">
        {t('kundli.dashaBalance', { nakshatra: t(`nakshatra.${dasha.moonNakshatra}`), balance, lord: t(`graha.${dasha.mahadashas[0]!.lord}`) })}
      </AppText>
      <Card padding="flush">
        <Rows>
          {dasha.mahadashas.map((m) => (
            <Disclosure
              key={m.start}
              title={t(`graha.${m.lord}`)}
              titleWeight={600}
              label={`${t(`graha.${m.lord}`)} · ${range(m.start, m.end)}${m === current ? `, ${t('kundli.current')}` : ''}`}
              summary={
                <AppText variant="data" tone="muted">
                  {range(m.start, m.end)}
                </AppText>
              }
              initiallyOpen={m === current}
              badge={m === current ? <NowBadge label={t('kundli.current')} /> : undefined}
            >
              <View role="list" accessibilityLabel={t('kundli.antardashas', { lord: t(`graha.${m.lord}`) })} style={[styles.subList]}>
                {m.antardashas!.map((a) => (
                  <View key={a.start} role="listitem">
                    <Row
                      title={t(`graha.${a.lord}`)}
                      lines={[range(a.start, a.end)]}
                      highlight={a === currentSub}
                      badge={a === currentSub ? <NowBadge label={t('kundli.current')} /> : undefined}
                    />
                  </View>
                ))}
              </View>
            </Disclosure>
          ))}
        </Rows>
      </Card>
    </Section>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[3] },
  fields: { gap: space[4] },
  item: { paddingVertical: space[3], paddingHorizontal: space[5], gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between', gap: space[2] },
  house: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3], paddingVertical: space[3], paddingHorizontal: space[5] },
  houseNumber: { width: 28, height: 28, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  subList: { marginHorizontal: -space[5], borderRadius: radius.sm },
});
