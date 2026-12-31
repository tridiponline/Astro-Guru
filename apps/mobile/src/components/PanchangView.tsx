import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { LimbSpan, Panchang } from '@astro-guru/astrology-engine';
import { useAppStore } from '@/lib/store';
import { useRangeFormatter, useT, useTimeFormatter } from '@/lib/i18n';
import { font, space, useColors } from '@/lib/theme';
import { Body, Card, Fact, Notice, NowBadge, QualityBadge } from './ui';

function isNow(start: string, end: string, nowMs: number | null): boolean {
  return nowMs !== null && Date.parse(start) <= nowMs && nowMs < Date.parse(end);
}

function SpanList({ spans, ns, fmt, extra, night }: { spans: LimbSpan<string>[]; ns: string; fmt: (iso: string) => string; extra?: (s: LimbSpan<string>) => string; night?: boolean }) {
  const t = useT();
  const c = useColors();
  return (
    <View>
      {spans.map((s) => (
        <Text key={`${s.key}-${s.start}`} style={{ color: night ? c.onNight : c.text, fontSize: font.size.md }}>
          <Text style={{ fontWeight: '600' }}>{t(`${ns}.${s.key}`)}</Text>
          {extra ? ` ${extra(s)}` : ''} <Text style={{ color: night ? c.onNight : c.textMuted }}>{t('common.until', { time: fmt(s.end) })}</Text>
        </Text>
      ))}
    </View>
  );
}

/** A row in a list of timed periods; the "now" row is highlighted and announced. */
function PeriodRow({ name, note, time, right, now }: { name: string; note?: string; time: string; right?: ReactNode; now: boolean }) {
  const c = useColors();
  const t = useT();
  return (
    <View
      accessible
      accessibilityLabel={[name, note, time, now ? t('ui.now') : null].filter(Boolean).join(', ')}
      style={[styles.row, { borderBottomColor: c.border }, now && { backgroundColor: c.accentSoft }]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: now ? c.onAccentSoft : c.text, fontWeight: '600', fontSize: font.size.md }}>{name}</Text>
        {note ? <Text style={{ color: now ? c.onAccentSoft : c.textMuted, fontSize: font.size.sm }}>{note}</Text> : null}
        <Text style={{ color: now ? c.onAccentSoft : c.text, fontSize: font.size.md, fontVariant: ['tabular-nums'] }}>{time}</Text>
      </View>
      <View style={{ gap: space[1], alignItems: 'flex-end' }}>
        {right}
        {now ? <NowBadge /> : null}
      </View>
    </View>
  );
}

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const c = useColors();
  return (
    <View>
      <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen(!open)} style={styles.disclosure}>
        <Text style={{ color: c.link, fontSize: font.size.md, fontWeight: '600' }}>
          {open ? '▾' : '▸'} {title}
        </Text>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

export function PanchangView({ p, nowMs }: { p: Panchang; nowMs: number | null }) {
  const t = useT();
  const c = useColors();
  const fmt = useTimeFormatter(p.timeZone, p.date);
  const fmtRange = useRangeFormatter(p.timeZone, p.date);
  const monthSystem = useAppStore((s) => s.preferences.lunarMonthSystem);
  const month = p.lunarMonth[monthSystem];
  const sunriseMs = p.sun.sunrise ? Date.parse(p.sun.sunrise) : null;
  const nextSunriseMs = p.sun.nextSunrise ? Date.parse(p.sun.nextSunrise) : null;
  const inDay = <T extends { end: string; start: string }>(list: T[]) =>
    sunriseMs === null || nextSunriseMs === null ? list : list.filter((s) => Date.parse(s.end) > sunriseMs && Date.parse(s.start) < nextSunriseMs);
  const current = p.periods.filter((x) => isNow(x.start, x.end, nowMs));

  return (
    <View style={{ gap: space[4] }}>
      {p.warnings.length > 0 && <Notice>{t('ui.noSunriseWarning')}</Notice>}
      {current.length > 0 && (
        <View accessibilityLiveRegion="polite">
          <Notice>
            <Text style={{ fontWeight: '700' }}>{t('ui.now')}:</Text> {current.map((x) => t(`period.${x.key}`)).join(', ')}
          </Notice>
        </View>
      )}

      <Card title={t('ui.panchang')}>
        <Fact term={t('term.vara')}>{t(`vara.${p.vara.key}`)}</Fact>
        <Fact term={t('term.tithi')}>
          <SpanList spans={inDay(p.tithi)} ns="tithi" fmt={fmt} extra={(s) => `(${t(`paksha.${(s as Panchang['tithi'][number]).paksha}`)})`} />
        </Fact>
        <Fact term={t('term.nakshatra')}>
          <SpanList spans={inDay(p.nakshatra)} ns="nakshatra" fmt={fmt} />
        </Fact>
        <Fact term={t('term.yoga')}>
          <SpanList spans={inDay(p.yoga)} ns="yoga" fmt={fmt} />
        </Fact>
        <Fact term={t('term.karana')}>
          <SpanList spans={inDay(p.karana)} ns="karana" fmt={fmt} />
        </Fact>
      </Card>

      <Card title={t('ui.sunAndMoon')} night>
        <Fact night term={t('term.sunrise')}>{fmt(p.sun.sunrise)}</Fact>
        <Fact night term={t('term.sunset')}>{fmt(p.sun.sunset)}</Fact>
        <Fact night term={t('term.moonrise')}>{p.moon.moonrise ? fmt(p.moon.moonrise) : t('ui.noMoonEvent')}</Fact>
        <Fact night term={t('term.moonset')}>{p.moon.moonset ? fmt(p.moon.moonset) : t('ui.noMoonEvent')}</Fact>
        <Fact night term={t('term.moonSign')}>
          <SpanList night spans={inDay(p.moonSign)} ns="rashi" fmt={fmt} />
        </Fact>
        <Fact night term={t('term.sunSign')}>{t(`rashi.${p.sunSign[p.sunSign.length - 1]!.key}`)}</Fact>
      </Card>

      <Card title={t('ui.hinduCalendar')}>
        <Fact term={`${t('term.lunarMonth')} (${t(`term.${monthSystem}`)})`}>{`${month.adhika ? `${t('term.adhika')} ` : ''}${t(`month.${month.key}`)}`}</Fact>
        <Fact term={t('term.paksha')}>{t(`paksha.${p.tithi[0]!.paksha}`)}</Fact>
        <Fact term={t('term.vikramSamvat')}>{String(p.samvat.vikram)}</Fact>
        <Fact term={t('term.shakaSamvat')}>{String(p.samvat.shaka)}</Fact>
        <Fact term={t('term.ritu')}>{t(`ritu.${p.ritu}`)}</Fact>
        <Fact term={t('term.ayana')}>{t(`ayana.${p.ayana}`)}</Fact>
      </Card>

      {p.periods.length > 0 && (
        <Card title={t('term.periods')}>
          {p.periods.map((x) => (
            <PeriodRow
              key={`${x.key}-${x.start}`}
              name={t(`period.${x.key}`)}
              note={x.note ? t(`periodNote.${x.note}`) : undefined}
              time={fmtRange(x.start, x.end)}
              right={<QualityBadge quality={x.quality} />}
              now={isNow(x.start, x.end, nowMs)}
            />
          ))}
        </Card>
      )}

      {p.choghadiya.length > 0 && (
        <Card title={t('term.choghadiya')}>
          {(['day', 'night'] as const).map((part) => (
            <View key={part} style={{ gap: space[1] }}>
              <Text accessibilityRole="header" style={{ color: c.textMuted, fontWeight: '700', fontSize: font.size.sm, marginTop: space[2] }}>
                {t(`term.${part}`)}
              </Text>
              {p.choghadiya
                .filter((x) => x.part === part)
                .map((x) => (
                  <PeriodRow key={x.start} name={t(`choghadiya.${x.key}`)} time={fmtRange(x.start, x.end)} right={<QualityBadge quality={x.quality} />} now={isNow(x.start, x.end, nowMs)} />
                ))}
            </View>
          ))}
        </Card>
      )}

      {p.hora.length > 0 && (
        <Card>
          <Disclosure title={t('term.hora')}>
            {p.hora.map((h) => (
              <PeriodRow key={h.number} name={`${h.number}. ${t(`graha.${h.lord}`)}`} time={fmtRange(h.start, h.end)} now={isNow(h.start, h.end, nowMs)} />
            ))}
          </Disclosure>
        </Card>
      )}

      <Card>
        <Disclosure title={t('common.showMethod')}>
          <View style={{ gap: space[1] }}>
            <Body>• {t('method.ayanamsa', { system: 'Lahiri', value: p.method.ayanamsa.dms })}</Body>
            <Body>• {t(p.method.riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter')}</Body>
            <Body>• {t('method.day')}</Body>
            <Body>• {t('method.ephemeris', { name: p.method.ephemeris })}</Body>
            <Body>• {t('method.verified')}</Body>
            <Body>• {t('glossary.amantaPurnimanta')}</Body>
            <Body muted>
              {p.location.latitude.toFixed(4)}°, {p.location.longitude.toFixed(4)}° · {p.timeZone}
            </Body>
          </View>
        </Disclosure>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space[3], paddingVertical: space[2], paddingHorizontal: space[2], borderBottomWidth: StyleSheet.hairlineWidth },
  disclosure: { minHeight: 44, justifyContent: 'center' },
});
