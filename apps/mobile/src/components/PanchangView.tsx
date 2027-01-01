import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import type { Panchang, Quality } from '@astro-guru/astrology-engine';
import { useAppStore } from '@/lib/store';
import { useRangeText, useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { GlanceCard } from './today/GlanceCard';
import { LimbGrid } from './today/LimbGrid';
import { SkyPanel } from './today/SkyPanel';
import { AppText, Card, Disclosure, headingProps, MethodPanel, NowBadge, QualityBadge, Rows, Section, SegmentedTabs, TimeRange } from './ui';

function isNow(start: string, end: string, nowMs: number | null): boolean {
  return nowMs !== null && Date.parse(start) <= nowMs && nowMs < Date.parse(end);
}

/**
 * A row in a list of timed periods: the name (and note) with the quality badge
 * on the right, then the time range under it with the Now badge (if any) on
 * the right. The time no longer shares its line with the badge column, so a
 * range such as "11:40 pm – 12:33 am (next day)" has room at 320 and can
 * break only after the dash. The "now" row has the accent-soft background and
 * a 3px accent bar. It is read as one item whose label includes the
 * traditional quality: on iOS and Android that label replaces the children,
 * and the badge is the only other place the quality appears.
 */
export function PeriodRow({ name, note, quality, start, end, p, now }: { name: string; note?: string; quality: Quality; start: string; end: string; p: Panchang; now: boolean }) {
  const c = useColors();
  const t = useT();
  const range = useRangeText(p.timeZone, p.date);
  return (
    <View
      accessible
      accessibilityLabel={[name, note, t(`quality.${quality}`), range(start, end), now ? t('ui.now') : null].filter(Boolean).join(', ')}
      style={[styles.row, now && { backgroundColor: c.accentSoft, borderLeftColor: c.accent, borderLeftWidth: 3, paddingLeft: space[5] - 3 }]}
    >
      <View style={styles.rowLine}>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="body" weight={600} tone={now ? 'onAccentSoft' : 'default'}>
            {name}
          </AppText>
          {note ? (
            <AppText variant="bodySm" tone={now ? 'onAccentSoft' : 'muted'}>
              {note}
            </AppText>
          ) : null}
        </View>
        <QualityBadge quality={quality} />
      </View>
      <View style={[styles.rowLine, { alignItems: 'center' }]}>
        <TimeRange start={start} end={end} referenceDate={p.date} timeZone={p.timeZone} tone={now ? 'onAccentSoft' : 'default'} style={{ flex: 1 }} />
        {now ? <NowBadge /> : null}
      </View>
    </View>
  );
}

/** Hora row: number, graha (with Now), time. */
function HoraRow({ h, p, now }: { h: Panchang['hora'][number]; p: Panchang; now: boolean }) {
  const c = useColors();
  const t = useT();
  const range = useRangeText(p.timeZone, p.date);
  return (
    <View
      accessible
      accessibilityLabel={[`${h.number}. ${t(`graha.${h.lord}`)}`, range(h.start, h.end), now ? t('ui.now') : null].filter(Boolean).join(', ')}
      style={[styles.horaRow, now && { backgroundColor: c.accentSoft, borderLeftColor: c.accent, borderLeftWidth: 3, paddingLeft: space[3] - 3 }]}
    >
      <AppText variant="data" tone={now ? 'onAccentSoft' : 'muted'} style={styles.horaNum}>
        {String(h.number)}
      </AppText>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.horaHead}>
          <AppText variant="body" weight={600} tone={now ? 'onAccentSoft' : 'default'}>
            {t(`graha.${h.lord}`)}
          </AppText>
          {now ? <NowBadge /> : null}
        </View>
        <TimeRange start={h.start} end={h.end} referenceDate={p.date} timeZone={p.timeZone} tone={now ? 'onAccentSoft' : 'default'} />
      </View>
    </View>
  );
}

/** The parts a list has: a polar day with no next sunrise has daytime Choghadiya and Hora only. */
function parts(list: readonly { part: 'day' | 'night' }[]): ('day' | 'night')[] {
  return (['day', 'night'] as const).filter((x) => list.some((y) => y.part === x));
}

/** Day or night part holding now (today only); before sunrise it is night, otherwise day. */
function initialPart(p: Panchang, nowMs: number | null): 'day' | 'night' {
  if (nowMs === null || !p.sun.sunrise || !p.sun.sunset) return 'day';
  return nowMs < Date.parse(p.sun.sunrise) || nowMs >= Date.parse(p.sun.sunset) ? 'night' : 'day';
}

function HinduCalendar({ p }: { p: Panchang }) {
  const t = useT();
  const monthSystem = useAppStore((s) => s.preferences.lunarMonthSystem);
  const { width } = useWindowDimensions();
  const sideBySide = width >= 360;
  const month = p.lunarMonth[monthSystem];
  const facts: [string, string][] = [
    [`${t('term.lunarMonth')} (${t(`term.${monthSystem}`)})`, `${month.adhika ? `${t('term.adhika')} ` : ''}${t(`month.${month.key}`)}`],
    [t('term.paksha'), t(`paksha.${p.tithi[0]!.paksha}`)],
    [t('term.vikramSamvat'), String(p.samvat.vikram)],
    [t('term.shakaSamvat'), String(p.samvat.shaka)],
    [t('term.ritu'), t(`ritu.${p.ritu}`)],
    [t('term.ayana'), t(`ayana.${p.ayana}`)],
    [t('term.ayanaSidereal'), t(`ayana.${p.ayanaSidereal}`)],
  ];
  return (
    <Card variant="quiet">
      <AppText variant="subsection" {...headingProps(3)}>
        {t('ui.hinduCalendar')}
      </AppText>
      <View style={{ gap: space[3] }}>
        {facts.map(([term, value]) => (
          <View key={term} style={sideBySide ? styles.factRow : { gap: 2 }}>
            <AppText variant="eyebrow" tone="muted" style={sideBySide ? styles.factTerm : undefined}>
              {term}
            </AppText>
            <AppText variant="body" style={{ flex: sideBySide ? 1 : undefined }}>
              {value}
            </AppText>
          </View>
        ))}
      </View>
    </Card>
  );
}

/** Everything on Today below the page header, in reading order. */
export function PanchangView({ p, nowMs, prev }: { p: Panchang; nowMs: number | null; prev?: Panchang | null }) {
  const t = useT();
  const router = useRouter();
  const part = initialPart(p, nowMs);
  const dayCaption = p.sun.sunrise && p.sun.sunset ? <TimeRange start={p.sun.sunrise} end={p.sun.sunset} referenceDate={p.date} timeZone={p.timeZone} variant="bodySm" tone="muted" /> : null;
  const nightCaption =
    p.sun.sunset && p.sun.nextSunrise ? <TimeRange start={p.sun.sunset} end={p.sun.nextSunrise} referenceDate={p.date} timeZone={p.timeZone} variant="bodySm" tone="muted" /> : null;
  const caption = (x: 'day' | 'night') => (x === 'day' ? dayCaption : nightCaption);

  return (
    <>
      <GlanceCard p={p} nowMs={nowMs} prev={prev} />
      <SkyPanel p={p} />

      <Section title={t('ui.panchang')}>
        <LimbGrid p={p} />
        <HinduCalendar p={p} />
      </Section>

      {p.periods.length > 0 && (
        <Section title={t('term.periods')}>
          <Card padding="flush">
            <Rows>
              {p.periods.map((x) => (
                <PeriodRow
                  key={`${x.key}-${x.start}`}
                  name={t(`period.${x.key}`)}
                  note={x.note ? t(`periodNote.${x.note}`) : undefined}
                  start={x.start}
                  end={x.end}
                  p={p}
                  quality={x.quality}
                  now={isNow(x.start, x.end, nowMs)}
                />
              ))}
            </Rows>
          </Card>
        </Section>
      )}

      {p.choghadiya.length > 0 && (
        <Section title={t('term.choghadiya')}>
          <SegmentedTabs
            key={p.date}
            label={t('term.choghadiya')}
            initial={part}
            tabs={parts(p.choghadiya).map((x) => ({
              value: x,
              label: t(`term.${x}`),
              caption: caption(x),
              panel: (
                <Card padding="flush">
                  <Rows>
                    {p.choghadiya
                      .filter((c) => c.part === x)
                      .map((c) => (
                        <PeriodRow
                          key={c.start}
                          name={t(`choghadiya.${c.key}`)}
                          start={c.start}
                          end={c.end}
                          p={p}
                          quality={c.quality}
                          now={isNow(c.start, c.end, nowMs)}
                        />
                      ))}
                  </Rows>
                </Card>
              ),
            }))}
          />
        </Section>
      )}

      {p.hora.length > 0 && (
        <Card padding="flush">
          <Disclosure title={t('term.hora')} summary={t('ui.horaSummary')}>
            <SegmentedTabs
              key={p.date}
              label={t('term.hora')}
              initial={part}
              tabs={parts(p.hora).map((x) => ({
                value: x,
                label: t(`term.${x}`),
                caption: caption(x),
                panel: (
                  <View>
                    {p.hora
                      .filter((h) => h.part === x)
                      .map((h) => (
                        <HoraRow key={h.number} h={h} p={p} now={isNow(h.start, h.end, nowMs)} />
                      ))}
                  </View>
                ),
              }))}
            />
          </Disclosure>
        </Card>
      )}

      <MethodPanel
        summary={t('method.summary', { system: 'Lahiri', zone: p.timeZone })}
        lines={[
          t('method.ayanamsa', { system: 'Lahiri', value: p.method.ayanamsa.dms }),
          t(p.method.riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter'),
          t('method.day'),
          t('method.ayana'),
          t('method.ritu'),
          t('method.ephemeris', { name: p.method.ephemeris }),
          t('method.verified'),
          t('glossary.amantaPurnimanta'),
        ]}
        coords={`${p.location.latitude.toFixed(4)}°, ${p.location.longitude.toFixed(4)}° · ${p.timeZone}`}
        onAbout={() => router.push('/about')}
      />
    </>
  );
}

const styles = StyleSheet.create({
  row: { gap: 2, minHeight: 52, paddingVertical: space[3], paddingHorizontal: space[5] },
  rowLine: { flexDirection: 'row', alignItems: 'flex-start', gap: space[3] },
  horaRow: { flexDirection: 'row', gap: space[3], paddingVertical: space[2], paddingHorizontal: space[3], borderRadius: 6 },
  horaNum: { width: 32 },
  horaHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  factRow: { flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
  factTerm: { width: '40%', minWidth: 128 },
});
