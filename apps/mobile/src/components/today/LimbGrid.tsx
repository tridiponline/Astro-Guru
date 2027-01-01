import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import type { LimbSpan, Panchang } from '@astro-guru/astrology-engine';
import { useT, useTimeFormatter } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { AppText, Card } from '../ui';

/** Each span of a limb with its end time; the first span is the one at sunrise. */
export function SpanList({
  spans,
  ns,
  fmt,
  extra,
  night,
  lead,
}: {
  spans: LimbSpan<string>[];
  ns: string;
  fmt: (iso: string) => string;
  extra?: (s: LimbSpan<string>) => string;
  night?: boolean;
  /** Show the first span large (limb grid) rather than as a plain line. */
  lead?: boolean;
}) {
  const t = useT();
  return (
    <View style={{ gap: space[2] }}>
      {spans.map((s, i) =>
        lead && i === 0 ? (
          <View key={`${s.key}-${s.start}`} style={{ gap: 2 }}>
            <AppText variant="subsection">
              {t(`${ns}.${s.key}`)}
              {extra ? (
                <AppText variant="body" tone="muted">
                  {` ${extra(s)}`}
                </AppText>
              ) : null}
            </AppText>
            <AppText variant="data" tone="muted">
              {t('common.until', { time: fmt(s.end) }).replace(/ /g, '\u00A0')}
            </AppText>
          </View>
        ) : (
          <AppText key={`${s.key}-${s.start}`} variant="body" tone={night ? 'onNight' : 'default'}>
            <AppText variant="body" weight={lead ? 500 : 600} tone={night ? 'onNight' : 'default'}>
              {t(`${ns}.${s.key}`)}
            </AppText>
            {extra ? ` ${extra(s)}` : ''}{' '}
            <AppText variant="body" tone={night ? 'onNightMuted' : 'muted'}>
              {t('common.until', { time: fmt(s.end) }).replace(/ /g, '\u00A0')}
            </AppText>
          </AppText>
        ),
      )}
    </View>
  );
}

function Limb({ term, children, wide }: { term: string; children: ReactNode; wide?: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.limb, { backgroundColor: c.surface }, wide ? styles.full : styles.half]}>
      <AppText variant="eyebrow" tone="muted">
        {term}
      </AppText>
      {children}
    </View>
  );
}

/** Weekday across the top, then Tithi, Nakshatra, Yoga and Karana (two columns on tablets). */
export function LimbGrid({ p, inDay }: { p: Panchang; inDay: <T extends { start: string; end: string }>(list: T[]) => T[] }) {
  const t = useT();
  const c = useColors();
  const fmt = useTimeFormatter(p.timeZone, p.date);
  const { width } = useWindowDimensions();
  const twoColumns = width >= 700;
  const limbs = [
    { term: 'term.tithi', spans: inDay(p.tithi), ns: 'tithi', extra: (s: LimbSpan<string>) => `(${t(`paksha.${(s as Panchang['tithi'][number]).paksha}`)})` },
    { term: 'term.nakshatra', spans: inDay(p.nakshatra), ns: 'nakshatra' },
    { term: 'term.yoga', spans: inDay(p.yoga), ns: 'yoga' },
    { term: 'term.karana', spans: inDay(p.karana), ns: 'karana' },
  ];
  return (
    <Card padding="flush">
      <View style={[styles.grid, { backgroundColor: c.divider }]}>
        <Limb term={t('term.vara')} wide>
          <AppText variant="subsection">{t(`vara.${p.vara.key}`)}</AppText>
        </Limb>
        {limbs.map((l) => (
          <Limb key={l.term} term={t(l.term)} wide={!twoColumns}>
            <SpanList spans={l.spans} ns={l.ns} fmt={fmt} extra={l.extra} lead />
          </Limb>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 1 },
  limb: { paddingVertical: space[4], paddingHorizontal: space[5], gap: space[1] },
  full: { width: '100%' },
  half: { flexGrow: 1, flexBasis: '45%' },
});
