import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Panchang, Quality } from '@astro-guru/astrology-engine';
import { glance, type GlanceEvent, type GlanceItem } from '@astro-guru/domain';
import { formatDuration } from '@astro-guru/i18n';
import { useLocale, useT, useTimeFormatter } from '@/lib/i18n';
import { space } from '@/lib/theme';
import { AppText, Card, Divider, headingProps, Notice, QualityBadge, TimeRange } from '../ui';

const nb = (s: string) => s.replace(/ /g, '\u00A0');

function GroupLabel({ children }: { children: string }) {
  return (
    <AppText variant="eyebrow" tone="muted" {...headingProps(3)}>
      {children}
    </AppText>
  );
}

function NowItem({ item, p }: { item: GlanceItem; p: Panchang }) {
  const t = useT();
  const fmt = useTimeFormatter(p.timeZone, p.date);
  const until = nb(t('common.until', { time: fmt(item.end) }));
  if (item.kind === 'hora') {
    return (
      <View role="listitem">
        <AppText variant="body">
          {t('glance.horaName', { graha: t(`graha.${item.key}`) })}
          <AppText variant="body" tone="muted">{` · ${until}`}</AppText>
        </AppText>
      </View>
    );
  }
  const name = item.kind === 'period' ? t(`period.${item.key}`) : t('glance.choghadiyaName', { name: t(`choghadiya.${item.key}`) });
  return (
    <View role="listitem" style={{ gap: 2 }}>
      <View style={styles.itemHead}>
        <AppText variant="subsection" style={{ flexShrink: 1 }}>
          {name}
        </AppText>
        {item.quality ? <QualityBadge quality={item.quality} /> : null}
      </View>
      <AppText variant="data" tone="muted">
        {until}
      </AppText>
      {item.note ? (
        <AppText variant="bodySm" tone="muted">
          {t(`periodNote.${item.note}`)}
        </AppText>
      ) : null}
    </View>
  );
}

function eventName(e: GlanceEvent, t: (k: string, p?: Record<string, string | number>) => string): string {
  switch (e.kind) {
    case 'sunrise':
    case 'sunset':
      return t(`term.${e.kind}`);
    case 'period':
      return t(`period.${e.key}`);
    case 'choghadiya':
      return t('glance.choghadiyaName', { name: t(`choghadiya.${e.key}`) });
    case 'tithi':
      return e.paksha ? `${t(`paksha.${e.paksha}`)} ${t(`tithi.${e.key}`)}` : t(`tithi.${e.key}`);
    case 'nakshatra':
      return t(`nakshatra.${e.key}`);
  }
}

/**
 * The answer first: what is in force now, what changes next (today only) and
 * the key times (Rahu Kaal, Abhijit Muhurta). Sunrise and sunset times are
 * never repeated here; they belong to the sky panel.
 */
export function GlanceCard({ p, nowMs, prev }: { p: Panchang; nowMs: number | null; prev?: Panchang | null }) {
  const t = useT();
  const locale = useLocale();
  const fmt = useTimeFormatter(p.timeZone, p.date);
  const g = glance(p, nowMs, prev);
  const next = g.next;
  const inMinutes = next && nowMs !== null ? Math.max(1, Math.round((Date.parse(next.at) - nowMs) / 60_000)) : 0;
  const groups: ReactNode[] = [];

  if (g.now.length > 0) {
    groups.push(
      <View key="now" style={styles.group}>
        <GroupLabel>{t('ui.now')}</GroupLabel>
        {/* The only live region: it changes at real boundaries, never every minute. */}
        <View role="list" accessibilityLiveRegion="polite" aria-live="polite" style={styles.group}>
          {g.now.map((item) => (
            <NowItem key={`${item.kind}-${item.key}-${item.start}`} item={item} p={p} />
          ))}
        </View>
      </View>,
    );
  }
  if (next) {
    const events = next.events.slice(0, 3);
    groups.push(
      <View key="next" style={styles.group}>
        <GroupLabel>{t('glance.next')}</GroupLabel>
        {/* One text run, so the time never reads as a bare sunrise or sunset time. */}
        <AppText variant="dataLg">
          {nb(fmt(next.at))}
          <AppText variant="body" tone="muted">{` · ${t('glance.in', { duration: formatDuration(inMinutes, locale) })}`}</AppText>
        </AppText>
        <View style={{ gap: space[1] }}>
          {events.map((e, i) => {
            const name = eventName(e, t);
            const edge = 'edge' in e ? e.edge : 'begins';
            const quality: Quality | undefined = 'edge' in e && e.edge === 'begins' && (e.kind === 'period' || e.kind === 'choghadiya') ? e.quality : undefined;
            return (
              <View key={i} style={styles.itemHead}>
                <AppText variant="body" style={{ flexShrink: 1 }}>
                  {'edge' in e ? t(edge === 'ends' ? 'glance.ends' : 'glance.begins', { name }) : name}
                </AppText>
                {quality ? <QualityBadge quality={quality} /> : null}
              </View>
            );
          })}
        </View>
      </View>,
    );
  }
  if (g.keyTimes.length > 0) {
    groups.push(
      <View key="key" style={styles.group}>
        <GroupLabel>{t('glance.keyTimes')}</GroupLabel>
        {g.keyTimes.map((x) => (
          <View key={`${x.key}-${x.start}`} style={{ gap: 2 }}>
            <View style={styles.itemHead}>
              <AppText variant="body" weight={600} style={{ flexShrink: 1 }}>
                {t(`period.${x.key}`)}
              </AppText>
              <QualityBadge quality={x.quality} />
            </View>
            <TimeRange start={x.start} end={x.end} referenceDate={p.date} timeZone={p.timeZone} />
            {x.note ? (
              <AppText variant="bodySm" tone="muted">
                {t(`periodNote.${x.note}`)}
              </AppText>
            ) : null}
          </View>
        ))}
      </View>,
    );
  }

  return (
    <View role="region" accessibilityLabel={t('glance.title')}>
      <Card>
        {/* Polar dates: one note for each day boundary that does not exist. */}
        {p.warnings.map((w) => (
          <Notice key={w} tone="attention">
            {t(`panchangWarning.${w}`)}
          </Notice>
        ))}
        {/* A tithi boundary within the engine's measured error of a sunrise (audit CALC-8): guidance, not an alarm. */}
        {p.nearBoundary.map((f) => (
          <Notice key={f.key}>{t(`nearBoundary.${f.key}`, { seconds: f.marginSeconds, budget: f.budgetSeconds })}</Notice>
        ))}
        {groups.map((group, i) => (
          <View key={i} style={{ gap: space[4] }}>
            {i > 0 ? <Divider /> : null}
            {group}
          </View>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space[3] },
  itemHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space[3], rowGap: space[1] },
});
