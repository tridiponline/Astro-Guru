import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { useRouter } from 'expo-router';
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
import { ChipGroup, SwitchRow, TimeField, ToggleChip } from '@/components/fields';
import { ChoosePlace, PlaceEyebrow } from '@/components/PlacePicker';
import {
  AppText,
  Button,
  Card,
  Choice,
  Disclosure,
  EmptyState,
  headingProps,
  IconButton,
  MethodPanel,
  Notice,
  PageHeader,
  ScoreBadge,
  Screen,
  ScreenSkeleton,
  SegmentedControl,
} from '@/components/ui';
import { useDateFormatter, useDayRangeFormatter, useLocale, useT } from '@/lib/i18n';
import { useActions, useAppStore } from '@/lib/store';
import { radius, space, useColors } from '@/lib/theme';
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
        <ScreenSkeleton />
      </Screen>
    );
  }
  if (!place) {
    return (
      <Screen scrollRef={scrollRef}>
        <ChoosePlace autoFocus onSelect={(pl) => actions.setPreferences({ place: pl })} />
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
      <PageHeader title={t('muhurat.title')} eyebrow={<PlaceEyebrow place={place} />} lede={t('muhurat.lede')} />

      <Card>
        <AppText variant="section" {...headingProps(2)}>
          {t('muhurat.formHeading')}
        </AppText>
        <View style={styles.group}>
          <AppText variant="label">
            {t('muhurat.startDate')}: {formatDate(startDate)}
          </AppText>
          <View style={styles.row}>
            <IconButton icon="chevronLeft" label={t('common.previous')} onPress={() => startDate > '1900-01-01' && update({ startDate: addDays(startDate, -1) })} />
            <IconButton icon="chevronRight" label={t('common.next')} onPress={() => startDate < '2100-12-31' && update({ startDate: addDays(startDate, 1) })} />
            {startDate !== today ? <Button label={t('common.today')} onPress={() => update({ startDate: null })} /> : null}
          </View>
        </View>
        <SegmentedControl
          legend={t('muhurat.days')}
          value={String(form.days)}
          options={MUHURAT_DAY_CHOICES.map((n) => ({ value: String(n), label: t('ui.dayCount', { count: n }) }))}
          onChange={(v) => update({ days: Number(v) })}
        />

        <View style={styles.group}>
          <SegmentedControl
            legend={t('muhurat.timeOfDay')}
            value={form.timeMode}
            options={[
              { value: 'any', label: t('muhurat.anyTime') },
              { value: 'between', label: t('muhurat.between') },
            ]}
            onChange={(timeMode) => update({ timeMode })}
          />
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
              <AppText variant="bodySm" tone="muted">
                {t('muhurat.timeHint')}
              </AppText>
            </View>
          ) : null}
        </View>

        <ChipGroup label={t('muhurat.avoid')}>
          {AVOIDABLE_PERIODS.map((k) => (
            <ToggleChip key={k} label={t(`period.${k}`)} value={form.avoid.includes(k)} onChange={(on) => update({ avoid: toggled(form.avoid, k, on) })} />
          ))}
        </ChipGroup>

        <Choice
          label={t('muhurat.choghadiyaLegend')}
          value={form.choghadiya}
          options={(Object.keys(CHOGHADIYA_FILTERS) as ChoghadiyaFilter[]).map((k) => ({ value: k, label: t(`muhurat.choghadiyaFilter.${k}`) }))}
          onChange={(v) => update({ choghadiya: v })}
        />
        <SwitchRow label={t('muhurat.skipRikta')} value={form.skipRikta} onChange={(on) => update({ skipRikta: on })} />

        <View style={[styles.more, { borderColor: c.divider }]}>
          <Disclosure title={t('muhurat.moreFilters')}>
            <ChipGroup label={t('muhurat.prefer')}>
              {PREFERRABLE_PERIODS.map((k) => (
                <ToggleChip key={k} label={t(`period.${k}`)} value={form.prefer.includes(k)} onChange={(on) => update({ prefer: toggled(form.prefer, k, on) })} />
              ))}
            </ChipGroup>
            <SegmentedControl
              legend={t('muhurat.minDuration')}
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
        </View>

        <Button label={t('muhurat.search')} variant="primary" onPress={() => void search()} busy={progress !== null} />
        {progress ? (
          <View
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.done}
            accessibilityLabel={t('muhurat.search')}
            style={[styles.progress, { backgroundColor: c.surfaceSunken }]}
          >
            <View style={[styles.progressValue, { backgroundColor: c.accent, width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }]} />
          </View>
        ) : null}
        <AppText variant="body" aria-live="polite" accessibilityLiveRegion="polite">
          {statusText}
        </AppText>
        {error ? <Notice tone="error">{error}</Notice> : null}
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
      ) : (
        <EmptyState icon="muhurat" title={t('muhurat.emptyTitle')} body={t('muhurat.emptyBody', { button: t('muhurat.search') })} />
      )}

      <AppText variant="bodySm" tone="muted">
        {t('muhurat.activityNote')}
      </AppText>
    </Screen>
  );
}

function Results({ run, place }: { run: Run; place: Place }) {
  const t = useT();
  const router = useRouter();
  const formatDate = useDateFormatter();
  const [order, setOrder] = useState<'date' | 'score'>('date');
  const [shown, setShown] = useState(PAGE);
  const { result } = run;
  const ordered = order === 'score' ? rankWindows(result.windows) : result.windows;
  // Days that could not be searched (polar days, a date the clock skipped), one notice per reason; excluded weekdays are the person's own choice.
  const skipped = MUHURAT_SKIP_REASONS.filter((r) => r !== 'weekday-excluded')
    .map((reason) => ({ reason, dates: result.skippedDays.filter((d) => d.reason === reason).map((d) => d.date) }))
    .filter((s) => s.dates.length > 0);
  const method = result.method.panchang;

  return (
    <View style={{ gap: space[4] }}>
      <AppText variant="section" {...headingProps(2)}>
        {t('muhurat.resultsHeading')}
      </AppText>
      {result.windows.length > 1 ? (
        <SegmentedControl
          legend={t('muhurat.order')}
          value={order}
          options={[
            { value: 'date', label: t('muhurat.orderDate') },
            { value: 'score', label: t('muhurat.orderScore') },
          ]}
          onChange={setOrder}
        />
      ) : null}
      <AppText variant="bodySm" tone="muted">
        {t('muhurat.scoreHelp')}
      </AppText>
      {skipped.map(({ reason, dates }) => (
        <Notice key={reason} tone="attention">
          {t(`muhurat.skipped.${reason}`, {
            dates:
              dates.length <= 3
                ? dates.map((d) => formatDate(d, 'medium')).join(', ')
                : t('common.range', { start: formatDate(dates[0]!, 'medium'), end: formatDate(dates.at(-1)!, 'medium') }),
          })}
        </Notice>
      ))}
      {result.windows.length === 0 ? <Notice>{t('muhurat.noResults')}</Notice> : null}
      <View role="list" style={{ gap: space[4] }}>
        {ordered.slice(0, shown).map((w) => (
          <WindowCard key={w.start} w={w} timeZone={place.timeZone} />
        ))}
      </View>
      {shown < ordered.length ? <Button label={t('muhurat.showMore')} onPress={() => setShown(shown + PAGE)} /> : null}
      <MethodPanel
        summary={t('method.summary', { system: 'Lahiri', zone: place.timeZone })}
        lines={[
          ...result.method.rules.map((r) => t(`muhurat.rule.${r}`)),
          ...(method ? [t('method.ayanamsa', { system: 'Lahiri', value: method.ayanamsa.dms }), t(method.riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter')] : []),
          t('method.verified'),
        ]}
        coords={`${place.latitude.toFixed(4)}°, ${place.longitude.toFixed(4)}° · ${place.timeZone}`}
        onAbout={() => router.push('/about')}
      />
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
  const nb = (s: string) => s.replace(/ /g, '\u00A0');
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
  const date = formatDate(w.date, 'medium');
  const range = fmtRange(w.start, w.end, w.date);
  // Keep each time whole; a line may break only around the dash.
  const timeText = range.split(' – ').map(nb).join(' – ');
  // The score sits on the date line, so the time below has the card's full width (at 320 a
  // badge column beside it left too little room for "6:44 am (next day)"). The badge stays
  // outside the heading, which is one accessible element on iOS and Android.
  const [badgeWidth, setBadgeWidth] = useState(0);

  return (
    <View role="listitem">
      <Card>
        <View>
          {/* One heading named "date · time", drawn as a date overline and a large time. */}
          <View accessible {...headingProps(3)} accessibilityLabel={`${date} · ${range}`} style={{ gap: 2 }}>
            <View style={[styles.windowDate, { paddingRight: badgeWidth + space[3] }]}>
              <AppText variant="eyebrow" tone="muted">
                {date}
              </AppText>
            </View>
            <AppText variant="dataLg">{timeText}</AppText>
          </View>
          <View style={styles.windowScore} onLayout={(e) => setBadgeWidth(Math.ceil(e.nativeEvent.layout.width))}>
            <ScoreBadge score={w.bestScore} />
          </View>
        </View>
        <AppText variant="bodySm" tone="muted">
          {formatDuration(w.durationMinutes, locale)} · {t('term.tithi')}: {tithis} · {t('term.nakshatra')}: {nakshatras}
        </AppText>
        <View role="list" accessibilityLabel={t('muhurat.parts')} style={{ gap: space[2] }}>
          {w.segments.map((s) => {
            const periods = s.factors.filter((f) => f.kind === 'period').map((f) => t(`period.${f.key}`));
            return (
              <View key={s.start} role="listitem" style={[styles.part, { borderLeftColor: c.divider }]}>
                <AppText variant="bodySm">
                  <AppText variant="bodySm" tone="muted">
                    {fmtRange(s.start, s.end, w.date).split(' – ').map(nb).join(' – ')}
                  </AppText>
                  {' · '}
                  {s.choghadiya ? `${t(`choghadiya.${s.choghadiya.key}`)} ${t('term.choghadiya')} (${t(`quality.${s.choghadiya.quality}`)})` : ''}
                  {periods.length > 0 ? ` · ${periods.join(', ')}` : ''}
                  {' · '}
                  {t('muhurat.score', { score: s.score })}
                </AppText>
              </View>
            );
          })}
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[2] },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  pair: { flexDirection: 'row', gap: space[3] },
  more: { borderTopWidth: 1, borderBottomWidth: 1, marginHorizontal: -space[5] },
  progress: { height: 6, borderRadius: radius.pill, overflow: 'hidden' },
  progressValue: { height: 6, borderRadius: radius.pill },
  windowDate: { minHeight: 24, justifyContent: 'center' },
  windowScore: { position: 'absolute', top: 0, right: 0 },
  part: { paddingLeft: space[3], borderLeftWidth: 2 },
});
