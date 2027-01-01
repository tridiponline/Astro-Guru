import { useId, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import type { Panchang } from '@astro-guru/astrology-engine';
import { useT, useTimeFormatter } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { Icon, type IconName } from '../icons';
import { AppText, headingProps } from '../ui';
import { SpanList } from './LimbGrid';

function SkyTime({ icon, term, children }: { icon: IconName; term: string; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={styles.time}>
      <View style={styles.term}>
        <Icon name={icon} size={16} color={c.onNightMuted} />
        <AppText variant="eyebrow" tone="onNightMuted">
          {term}
        </AppText>
      </View>
      {children}
    </View>
  );
}

/** Sunrise, sunset, moonrise and moonset on the night gradient, then the Moon and Sun signs. */
export function SkyPanel({ p, inDay }: { p: Panchang; inDay: <T extends { start: string; end: string }>(list: T[]) => T[] }) {
  const t = useT();
  const c = useColors();
  const fmt = useTimeFormatter(p.timeZone, p.date);
  const gradientId = `sky${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const moon = (iso: string | null) =>
    iso ? (
      <AppText variant="dataLg" tone="onNight">
        {fmt(iso)}
      </AppText>
    ) : (
      <AppText variant="bodySm" tone="onNight">
        {t('ui.noMoonEvent')}
      </AppText>
    );
  return (
    <View role="region" accessibilityLabel={t('ui.sunAndMoon')} style={styles.sky}>
      <View style={StyleSheet.absoluteFill} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width="100%" height="100%" preserveAspectRatio="none">
          <Defs>
            <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={c.nightDeep} />
              <Stop offset="1" stopColor={c.night} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${gradientId})`} />
        </Svg>
      </View>
      <AppText variant="section" tone="onNight" {...headingProps(2)}>
        {t('ui.sunAndMoon')}
      </AppText>
      <View style={styles.grid}>
        <SkyTime icon="sunrise" term={t('term.sunrise')}>
          <AppText variant="dataLg" tone="onNight">
            {fmt(p.sun.sunrise)}
          </AppText>
        </SkyTime>
        <SkyTime icon="sunset" term={t('term.sunset')}>
          <AppText variant="dataLg" tone="onNight">
            {fmt(p.sun.sunset)}
          </AppText>
        </SkyTime>
        <SkyTime icon="moonrise" term={t('term.moonrise')}>
          {moon(p.moon.moonrise)}
        </SkyTime>
        <SkyTime icon="moonset" term={t('term.moonset')}>
          {moon(p.moon.moonset)}
        </SkyTime>
      </View>
      <View style={[styles.rule, { backgroundColor: c.onNight }]} />
      <View style={{ gap: space[3] }}>
        <View style={{ gap: space[1] }}>
          <AppText variant="eyebrow" tone="onNightMuted">
            {t('term.moonSign')}
          </AppText>
          <SpanList spans={inDay(p.moonSign)} ns="rashi" fmt={fmt} night />
        </View>
        <View style={{ gap: space[1] }}>
          <AppText variant="eyebrow" tone="onNightMuted">
            {t('term.sunSign')}
          </AppText>
          <AppText variant="body" weight={600} tone="onNight">
            {t(`rashi.${p.sunSign[p.sunSign.length - 1]!.key}`)}
          </AppText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sky: { borderRadius: radius.lg, overflow: 'hidden', padding: space[6], gap: space[4] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space[4], columnGap: space[6] },
  time: { flexBasis: '40%', flexGrow: 1, gap: space[1] },
  term: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  rule: { height: 1, opacity: 0.18 },
});
