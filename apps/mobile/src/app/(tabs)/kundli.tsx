import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import { computeKundli, type Kundli, type NodeType } from '@astro-guru/astrology-engine';
import { BirthDetailsSchema, CHART_STYLES, currentPeriod, kundliInputFor, type BirthDetails, type Place, type Profile } from '@astro-guru/domain';
import { formatClockTime } from '@astro-guru/i18n';
import { useRouter } from 'expo-router';
import { Disclosure, TextField } from '@/components/fields';
import { KundliChart } from '@/components/KundliChart';
import { PlacePicker } from '@/components/PlacePicker';
import { Body, Button, Card, Choice, Heading, Notice, NowBadge, Screen } from '@/components/ui';
import { useDateFormatter, useLocale, useT } from '@/lib/i18n';
import { useActions, useAppStore } from '@/lib/store';
import { font, radius, space, useColors } from '@/lib/theme';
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
        <ActivityIndicator accessibilityLabel={t('common.loading')} />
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

  return (
    <Screen scrollRef={scrollRef}>
      <View style={{ gap: space[1] }}>
        <Heading>{t('kundli.title')}</Heading>
        <Body>{t('kundli.lede')}</Body>
      </View>

      {profiles.length > 0 && !showForm && active && (
        <Card>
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
            <Button label={t('kundli.addProfile')} onPress={() => show({ kind: 'add' })} />
            <Button label={t('kundli.editProfile')} onPress={() => show({ kind: 'edit', id: active.id })} />
            <Button label={t('kundli.deleteProfile')} variant="danger" onPress={() => setConfirmDelete(true)} />
          </View>
          {confirmDelete && (
            <View accessibilityLiveRegion="polite" style={{ gap: space[2] }}>
              <Body>{t('kundli.deleteProfileConfirm', { name: active.name })}</Body>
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
            </View>
          )}
        </Card>
      )}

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

      <Body muted>{t('kundli.disclaimer')}</Body>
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
  const c = useColors();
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
    <Card title={initial ? t('kundli.editProfile') : t('kundli.addProfile')}>
      <Body muted>{t('kundli.privacyNote')}</Body>
      <TextField label={t('kundli.name')} value={name} onChange={setName} maxLength={80} autoCapitalize="words" autoCorrect={false} />
      <Choice label={t('kundli.relation')} value={relation} options={RELATIONS.map((r) => ({ value: r, label: t(`kundli.relationOption.${r}`) }))} onChange={setRelation} />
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
      <Choice
        label={t('kundli.timeAccuracy')}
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
      <View style={{ gap: space[1] }}>
        <Text style={{ color: c.text, fontWeight: '700', fontSize: font.size.md }}>{t('kundli.birthPlace')}</Text>
        <PlacePicker allowLocate={false} initialQuery={place ? placeText(place) : ''} onSelect={setPlace} />
      </View>
      {error ? (
        <Text role="alert" style={{ color: c.inauspicious, fontSize: font.size.md }}>
          {error}
        </Text>
      ) : null}
      <View style={styles.row}>
        <Button label={t('kundli.saveProfile')} variant="primary" onPress={submit} />
        {canCancel ? <Button label={t('common.cancel')} onPress={onCancel} /> : null}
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
  const c = useColors();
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
      <Card title={profile.name}>
        <Body>
          {birth.time && birth.timeAccuracy !== 'unknown'
            ? t('kundli.bornAt', { date: formatDate(birth.date), time: formatClockTime(birth.time, locale, hour12), place: placeText(birth.place) })
            : t('kundli.bornOn', { date: formatDate(birth.date), place: placeText(birth.place) })}
        </Body>
        <Body muted>{t('kundli.offset', { offset: formatOffset(k.birth.utcOffsetMinutes) })}</Body>
        {k.warnings.map((w) => (
          <Notice key={w}>{t(`kundli.warning.${w}`)}</Notice>
        ))}
        <Choice
          label={t('kundli.chartStyle')}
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
            <Body>{t('kundli.noTime')}</Body>
          </>
        )}
        {moonRange ? (
          <Body>
            {t('kundli.moonRange', {
              nakshatras: sequence(moonRange.nakshatras.map((n) => t(`nakshatra.${n}`))),
              rashis: sequence(moonRange.rashis.map(rashiName)),
            })}
          </Body>
        ) : null}
        <Button
          label={t('companion.askAboutChart')}
          accessibilityRole="link"
          onPress={() => router.navigate({ pathname: '/companion', params: { profile: profile.id } })}
        />
      </Card>

      <Card title={t('kundli.positions')}>
        {moonRange ? <Body muted>{t('kundli.noonNote')}</Body> : null}
        {k.ascendant && (
          <Row
            title={t('kundli.ascendant')}
            lines={[
              `${rashiName(k.ascendant.rashi)} · ${k.ascendant.dms}`,
              `${t(`nakshatra.${k.ascendant.nakshatra}`)} (${k.ascendant.pada}) · ${t('kundli.houseN', { n: 1 })} · ${t('kundli.navamsa')}: ${rashiName(k.ascendant.navamsa)}`,
            ]}
          />
        )}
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
              lines={[
                `${rashiName(g.rashi)} · ${g.dms}${g.retrograde ? ` · ${t('kundli.retrograde')}` : ''}`,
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
      </Card>

      <Card title={k.ascendant ? t('kundli.housesHeading') : `${t('kundli.housesHeading')} · ${t('kundli.chandraChart')}`}>
        {houses.map((h) => (
          <Row
            key={h.number}
            title={`${t('kundli.houseN', { n: h.number })}: ${rashiName(h.rashi)}`}
            lines={[
              `${t('kundli.houseLord')}: ${t(`graha.${h.lord}`)}`,
              `${t('kundli.occupants')}: ${h.grahas.length ? h.grahas.map((g) => t(`graha.${g}`)).join(', ') : t('kundli.empty')}`,
            ]}
          />
        ))}
      </Card>

      {k.dasha ? <Dasha dasha={k.dasha} /> : null}

      <Card>
        <Disclosure title={t('common.showMethod')}>
          <View style={{ gap: space[1] }}>
            <Body>{t('method.ayanamsa', { system: 'Lahiri', value: k.method.ayanamsa.dms })}</Body>
            <Body>{t('kundli.methodNodes', { type: t(`kundli.nodeType.${k.method.nodes}`) })}</Body>
            <Body>{t('kundli.methodHouses')}</Body>
            <Body>{t('kundli.methodNavamsa')}</Body>
            <Body>{t('kundli.methodDasha', { days: k.method.dasha.yearDays })}</Body>
            <Body>{t('method.ephemeris', { name: k.method.ephemeris })}</Body>
            <Body>{t('kundli.methodVerified')}</Body>
            <Text style={{ color: c.textMuted, fontSize: font.size.sm }}>
              {birth.place.latitude.toFixed(4)}°, {birth.place.longitude.toFixed(4)}° · {birth.place.timeZone} · {k.birth.utc}
            </Text>
          </View>
        </Disclosure>
      </Card>
    </>
  );
}

/** One entry of a list that the web shows as a table row. */
function Row({ title, lines, highlight, badge }: { title: string; lines: string[]; highlight?: boolean; badge?: ReactNode }) {
  const c = useColors();
  return (
    <View style={[styles.item, { borderColor: c.border }, highlight && { backgroundColor: c.accentSoft, borderRadius: radius.sm }]}>
      <View style={styles.titleRow}>
        <Text style={{ color: c.text, fontSize: font.size.md, fontWeight: '700' }}>{title}</Text>
        {badge}
      </View>
      {lines.map((l, i) => (
        <Text key={i} style={{ color: c.text, fontSize: font.size.md }}>
          {l}
        </Text>
      ))}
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
    <Card title={t('kundli.dashaHeading')}>
      <Body muted>{t('kundli.dashaLede')}</Body>
      <Body>{t('kundli.dashaBalance', { nakshatra: t(`nakshatra.${dasha.moonNakshatra}`), balance, lord: t(`graha.${dasha.mahadashas[0]!.lord}`) })}</Body>
      {dasha.mahadashas.map((m) => (
        <Disclosure
          key={m.start}
          title={`${t(`graha.${m.lord}`)} · ${range(m.start, m.end)}`}
          initiallyOpen={m === current}
          badge={m === current ? <NowBadge /> : undefined}
        >
          <View style={{ gap: space[1] }}>
            {m.antardashas!.map((a) => (
              <Row
                key={a.start}
                title={t(`graha.${a.lord}`)}
                lines={[range(a.start, a.end)]}
                highlight={a === currentSub}
                badge={a === currentSub ? <NowBadge /> : undefined}
              />
            ))}
          </View>
        </Disclosure>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  item: { borderTopWidth: StyleSheet.hairlineWidth * 2, paddingVertical: space[2], paddingHorizontal: space[1], gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space[2] },
});
