import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import {
  addDays,
  localDateOf,
  MUHURAT_SKIP_REASONS,
  NAKSHATRA_KEYS,
  PREFERRABLE_PERIODS,
  rankWindows,
  VARA_KEYS,
  type MuhuratResult,
  type MuhuratWindow,
} from '@astro-guru/astrology-engine';
import {
  AVOIDABLE_PERIODS,
  CHOGHADIYA_FILTERS,
  DEFAULT_MUHURAT_FORM,
  MUHURAT_DAY_CHOICES,
  MUHURAT_MIN_DURATIONS,
  muhuratFormToCriteria,
  searchMuhurat,
  toggled,
  type ChoghadiyaFilter,
  type MuhuratForm,
  type Place,
} from '@astro-guru/domain';
import { formatDuration } from '@astro-guru/i18n';
import { ChipGroup, Disclosure, SwitchRow, TimeField, ToggleChip } from '@/components/fields';
import { PlacePicker } from '@/components/PlacePicker';
import { Body, Button, Card, Choice, Heading, Notice, Screen } from '@/components/ui';
import { useDateFormatter, useDayRangeFormatter, useLocale, useT } from '@/lib/i18n';
import { useActions, useAppStore } from '@/lib/store';
import { font, radius, space, useColors } from '@/lib/theme';
import { useNow } from '@/lib/useNow';

const PAGE = 20;

interface Run {
  id: number;
  result: MuhuratResult;
  key: string;
  days: number;
}

const placeKey = (p: Place) => `${p.latitude},${p.longitude},${p.timeZone}`;

export default function MuhuratScreen() {
  const t = useT();
  const c = useColors();
  const hydrated = useAppStore((s) => s.hydrated);
  const place = useAppStore((s) => s.preferences.place);
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const actions = useActions();
  const formatDate = useDateFormatter();
  const nowMs = useNow();
  const [form, setForm] = useState<MuhuratForm>(DEFAULT_MUHURAT_FORM);
  const [run, setRun] = useState<Run | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const scrollToResults = useRef(false);
  // Every branch passes the ref: react-native-web only attaches a ScrollView's ref when it mounts.

  useEffect(() => () => abortRef.current?.abort(), []);

  if (!hydrated) {
    return (
      <Screen scrollRef={scrollRef}>
        <ActivityIndicator accessibilityLabel={t('common.loading')} />
      </Screen>
    );
  }
  if (!place) {
    return (
      <Screen scrollRef={scrollRef}>
        <Card>
          <Heading>{t('ui.choosePlaceTitle')}</Heading>
          <Body muted>{t('ui.choosePlaceLede')}</Body>
          <PlacePicker autoFocus onSelect={(pl) => actions.setPreferences({ place: pl })} />
        </Card>
      </Screen>
    );
  }

  const today = localDateOf(nowMs, place.timeZone);
  const startDate = form.startDate ?? today;
  const update = (patch: Partial<MuhuratForm>) => setForm((f) => ({ ...f, ...patch }));

  async function search() {
    if (!place) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setError(null);
    setProgress({ done: 0, total: form.days });
    try {
      const result = await searchMuhurat(
        { startDate, days: form.days, location: place, timeZone: place.timeZone, criteria: muhuratFormToCriteria(form), options: { riseSet } },
        { signal: controller.signal, onProgress: (done, total) => setProgress({ done, total }) },
      );
      scrollToResults.current = true;
      setRun((prev) => ({ id: (prev?.id ?? 0) + 1, result, key: placeKey(place), days: form.days }));
    } catch (err) {
      if (!controller.signal.aborted) setError(`${t('common.error')}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (abortRef.current === controller) setProgress(null);
    }
  }

  const current = run && run.key === placeKey(place) ? run : null;
  const statusText = progress
    ? t('muhurat.searching', progress)
    : current
      ? t('muhurat.resultCount', { count: current.result.windows.length, days: current.days })
      : '';

  return (
    <Screen scrollRef={scrollRef}>
      <View style={{ gap: space[1] }}>
        <Heading>{t('muhurat.title')}</Heading>
        <Text style={{ color: c.textMuted }}>
          {place.name}
          {place.region ? `, ${place.region}` : ''}
        </Text>
        <Body>{t('muhurat.lede')}</Body>
      </View>

      <Card title={t('muhurat.formHeading')}>
        <View style={{ gap: space[2] }}>
          <Text style={{ color: c.text, fontWeight: '600', fontSize: font.size.md }}>
            {t('muhurat.startDate')}: {formatDate(startDate)}
          </Text>
          <View style={styles.row}>
            <Button label={`‹ ${t('common.previous')}`} onPress={() => update({ startDate: addDays(startDate, -1) })} disabled={startDate <= '1900-01-01'} />
            {startDate !== today ? <Button label={t('common.today')} onPress={() => update({ startDate: null })} /> : null}
            <Button label={`${t('common.next')} ›`} onPress={() => update({ startDate: addDays(startDate, 1) })} disabled={startDate >= '2100-12-31'} />
          </View>
        </View>
        <Choice
          label={t('muhurat.days')}
          value={String(form.days)}
          options={MUHURAT_DAY_CHOICES.map((n) => ({ value: String(n), label: t('ui.dayCount', { count: n }) }))}
          onChange={(v) => update({ days: Number(v) })}
        />

        <Text style={[styles.groupLabel, { color: c.text }]}>{t('muhurat.timeOfDay')}</Text>
        <SwitchRow label={t('muhurat.between')} value={form.timeMode === 'between'} onChange={(on) => update({ timeMode: on ? 'between' : 'any' })} />
        {form.timeMode === 'between' ? (
          <View style={{ gap: space[2] }}>
            <View style={styles.pair}>
              <View style={{ flex: 1 }}>
                <TimeField label={t('muhurat.from')} value={form.from} onChange={(v) => update({ from: v })} />
              </View>
              <View style={{ flex: 1 }}>
                <TimeField label={t('muhurat.to')} value={form.to} onChange={(v) => update({ to: v })} />
              </View>
            </View>
            <Body muted style={{ fontSize: font.size.sm }}>
              {t('muhurat.timeHint')}
            </Body>
          </View>
        ) : null}

        <Text style={[styles.groupLabel, { color: c.text }]}>{t('muhurat.avoid')}</Text>
        {AVOIDABLE_PERIODS.map((k) => (
          <SwitchRow key={k} label={t(`period.${k}`)} value={form.avoid.includes(k)} onChange={(on) => update({ avoid: toggled(form.avoid, k, on) })} />
        ))}

        <Choice
          label={t('muhurat.choghadiyaLegend')}
          value={form.choghadiya}
          options={(Object.keys(CHOGHADIYA_FILTERS) as ChoghadiyaFilter[]).map((k) => ({ value: k, label: t(`muhurat.choghadiyaFilter.${k}`) }))}
          onChange={(v) => update({ choghadiya: v })}
        />
        <SwitchRow label={t('muhurat.skipRikta')} value={form.skipRikta} onChange={(on) => update({ skipRikta: on })} />

        <Disclosure title={t('muhurat.moreFilters')}>
          <Text style={[styles.groupLabel, { color: c.text }]}>{t('muhurat.prefer')}</Text>
          {PREFERRABLE_PERIODS.map((k) => (
            <SwitchRow key={k} label={t(`period.${k}`)} value={form.prefer.includes(k)} onChange={(on) => update({ prefer: toggled(form.prefer, k, on) })} />
          ))}
          <Choice
            label={t('muhurat.minDuration')}
            value={String(form.minDuration)}
            options={MUHURAT_MIN_DURATIONS.map((n) => ({ value: String(n), label: t('muhurat.minutes', { count: n }) }))}
            onChange={(v) => update({ minDuration: Number(v) })}
          />
          <ChipGroup label={t('muhurat.skipWeekdays')}>
            {VARA_KEYS.map((k) => (
              <ToggleChip key={k} label={t(`vara.${k}`)} value={form.skipWeekdays.includes(k)} onChange={(on) => update({ skipWeekdays: toggled(form.skipWeekdays, k, on) })} />
            ))}
          </ChipGroup>
          <ChipGroup label={t('muhurat.avoidNakshatras')}>
            {NAKSHATRA_KEYS.map((k) => (
              <ToggleChip
                key={k}
                label={t(`nakshatra.${k}`)}
                value={form.avoidNakshatras.includes(k)}
                onChange={(on) => update({ avoidNakshatras: toggled(form.avoidNakshatras, k, on) })}
              />
            ))}
          </ChipGroup>
        </Disclosure>

        <Button label={t('muhurat.search')} variant="primary" onPress={() => void search()} disabled={progress !== null} />
        <Text aria-live="polite" accessibilityLiveRegion="polite" style={{ color: c.text, fontSize: font.size.md }}>
          {statusText}
        </Text>
        {error ? (
          <Text accessibilityRole="alert" style={{ color: c.inauspicious }}>
            {error}
          </Text>
        ) : null}
      </Card>

      {current ? (
        <View
          key={current.id}
          onLayout={(e) => {
            if (!scrollToResults.current) return;
            scrollToResults.current = false;
            scrollRef.current?.scrollTo({ y: e.nativeEvent.layout.y, animated: false });
          }}
        >
          <Results run={current} place={place} />
        </View>
      ) : null}

      <Body muted>{t('muhurat.activityNote')}</Body>
    </Screen>
  );
}

function Results({ run, place }: { run: Run; place: Place }) {
  const t = useT();
  const formatDate = useDateFormatter();
  const [order, setOrder] = useState<'date' | 'score'>('date');
  const [shown, setShown] = useState(PAGE);
  const { result } = run;
  const ordered = order === 'score' ? rankWindows(result.windows) : result.windows;
  // Polar days that could not be searched, one notice per reason (excluded weekdays are the person's own choice).
  const skipped = MUHURAT_SKIP_REASONS.filter((r) => r !== 'weekday-excluded')
    .map((reason) => ({ reason, dates: result.skippedDays.filter((d) => d.reason === reason).map((d) => d.date) }))
    .filter((s) => s.dates.length > 0);
  const method = result.method.panchang;

  return (
    <View style={{ gap: space[4] }}>
      <Heading level={2}>{t('muhurat.resultsHeading')}</Heading>
      {result.windows.length > 1 ? (
        <Choice
          label={t('muhurat.order')}
          value={order}
          options={[
            { value: 'date', label: t('muhurat.orderDate') },
            { value: 'score', label: t('muhurat.orderScore') },
          ]}
          onChange={setOrder}
        />
      ) : null}
      <Body muted>{t('muhurat.scoreHelp')}</Body>
      {skipped.map(({ reason, dates }) => (
        <Notice key={reason}>
          {t(`muhurat.skipped.${reason}`, {
            dates:
              dates.length <= 3
                ? dates.map((d) => formatDate(d, 'medium')).join(', ')
                : t('common.range', { start: formatDate(dates[0]!, 'medium'), end: formatDate(dates.at(-1)!, 'medium') }),
          })}
        </Notice>
      ))}
      {result.windows.length === 0 ? <Notice>{t('muhurat.noResults')}</Notice> : null}
      {ordered.slice(0, shown).map((w) => (
        <WindowCard key={w.start} w={w} timeZone={place.timeZone} />
      ))}
      {shown < ordered.length ? <Button label={t('muhurat.showMore')} onPress={() => setShown(shown + PAGE)} /> : null}
      <Card>
        <Disclosure title={t('common.showMethod')}>
          {result.method.rules.map((r) => (
            <Body key={r}>• {t(`muhurat.rule.${r}`)}</Body>
          ))}
          {method ? <Body>• {t('method.ayanamsa', { system: 'Lahiri', value: method.ayanamsa.dms })}</Body> : null}
          {method ? <Body>• {t(method.riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter')}</Body> : null}
          <Body>• {t('method.verified')}</Body>
          <Body muted>
            {place.latitude.toFixed(4)}°, {place.longitude.toFixed(4)}° · {place.timeZone}
          </Body>
        </Disclosure>
      </Card>
    </View>
  );
}

/** Distinct consecutive values, e.g. a tithi that changes inside a window. */
function sequence<T>(items: T[], same: (a: T, b: T) => boolean): T[] {
  return items.filter((x, i) => i === 0 || !same(x, items[i - 1]!));
}

function WindowCard({ w, timeZone }: { w: MuhuratWindow; timeZone: string }) {
  const t = useT();
  const c = useColors();
  const locale = useLocale();
  const formatDate = useDateFormatter();
  const fmtRange = useDayRangeFormatter(timeZone);
  const tithis = sequence(
    w.segments.map((s) => s.tithi),
    (a, b) => a.number === b.number,
  )
    .map((x) => `${t(`paksha.${x.paksha}`)} ${t(`tithi.${x.key}`)}`)
    .join(' → ');
  const nakshatras = sequence(
    w.segments.map((s) => s.nakshatra),
    (a, b) => a === b,
  )
    .map((k) => t(`nakshatra.${k}`))
    .join(' → ');
  const good = w.bestScore > 0;

  return (
    <Card>
      <Heading level={3}>
        {formatDate(w.date, 'medium')} · {fmtRange(w.start, w.end, w.date)}
      </Heading>
      <View style={[styles.badge, { backgroundColor: good ? c.auspiciousSoft : c.neutralSoft }]}>
        <Text style={{ color: good ? c.auspicious : c.neutral, fontSize: font.size.sm, fontWeight: '600' }}>{t('muhurat.score', { score: w.bestScore })}</Text>
      </View>
      <Body muted>
        {formatDuration(w.durationMinutes, locale)} · {t('term.tithi')}: {tithis} · {t('term.nakshatra')}: {nakshatras}
      </Body>
      <View accessibilityRole="list" accessibilityLabel={t('muhurat.parts')} style={{ gap: space[1] }}>
        {w.segments.map((s) => {
          const periods = s.factors.filter((f) => f.kind === 'period').map((f) => t(`period.${f.key}`));
          return (
            <Text key={s.start} role="listitem" style={{ color: c.text, fontSize: font.size.sm, lineHeight: font.size.sm * 1.5 }}>
              <Text style={{ color: c.textMuted }}>{fmtRange(s.start, s.end, w.date)}</Text>
              {' · '}
              {s.choghadiya ? `${t(`choghadiya.${s.choghadiya.key}`)} ${t('term.choghadiya')} (${t(`quality.${s.choghadiya.quality}`)})` : ''}
              {periods.length > 0 ? ` · ${periods.join(', ')}` : ''}
              {' · '}
              {t('muhurat.score', { score: s.score })}
            </Text>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  pair: { flexDirection: 'row', gap: space[3] },
  groupLabel: { fontWeight: '600', fontSize: font.size.md, marginTop: space[2] },
  badge: { alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
});
