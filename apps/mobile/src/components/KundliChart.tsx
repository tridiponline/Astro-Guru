import { View } from 'react-native';
import Svg, { G, Polygon, Rect, Text as SvgText, TSpan } from 'react-native-svg';
import type { RashiKey } from '@astro-guru/astrology-engine';
import { CHART_SIZE, chartCells, labelRows, type ChartPlacement, type ChartStyle } from '@astro-guru/domain';
import { useT } from '@/lib/i18n';
import { nativeTextStyle, space, useColors, useLanguage } from '@/lib/theme';
import { AppText } from './ui';

const LINE = 15;
const LABEL_SIZE = 14;
const NUMBER_SIZE = 12;
const STROKE = 1.25;
/** Vertical nudge that centres a line of text on its y (react-native-svg has no reliable dominant-baseline). */
const centred = (size: number) => size * 0.35;

/**
 * North or South Indian chart drawn from the shared geometry (same as the web
 * chart). To screen readers it is one image named by its caption; the
 * positions list below carries the same information as text.
 */
export function KundliChart({
  style,
  firstRashi,
  placements,
  title,
  markFirstHouse,
}: {
  style: ChartStyle;
  firstRashi: RashiKey;
  placements: readonly ChartPlacement[];
  title: string;
  markFirstHouse: boolean;
}) {
  const t = useT();
  const c = useColors();
  const language = useLanguage();
  // The bundled faces (the family carries the weight): labels semibold, house numbers regular.
  const labelFont = nativeTextStyle('badge', language, 600).fontFamily;
  const numberFont = nativeTextStyle('bodySm', language, 400).fontFamily;
  const cells = chartCells(style, firstRashi, placements);
  const caption = t('kundli.chartCaption', { chart: title, style: t(`kundli.chartStyleOption.${style}`) });

  return (
    <View style={{ gap: space[2], width: '100%', maxWidth: 448, alignSelf: 'center' }}>
      <View role="img" aria-label={caption} style={{ width: '100%', aspectRatio: 1 }}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${CHART_SIZE} ${CHART_SIZE}`}>
          <Rect x={0.5} y={0.5} width={CHART_SIZE - 1} height={CHART_SIZE - 1} fill={c.surface} stroke={c.border} strokeWidth={STROKE} />
          {cells.map((cell) => {
            const labels = [
              ...(markFirstHouse && cell.isFirstHouse ? [t('kundli.ascendantShort')] : []),
              ...cell.grahas.map((g) => `${t(`grahaShort.${g.graha}`)}${g.retrograde ? `(${t('kundli.retrogradeShort')})` : ''}`),
            ];
            const rows = labelRows(labels, 2);
            const top = cell.center[1] - ((rows.length - 1) * LINE) / 2 + centred(LABEL_SIZE);
            const first = cell.isFirstHouse;
            return (
              <G key={cell.rashi}>
                <Polygon
                  points={cell.polygon.map((p) => p.join(',')).join(' ')}
                  fill={first ? c.accentSoft : 'none'}
                  stroke={c.border}
                  strokeWidth={STROKE}
                />
                <SvgText
                  x={cell.numberAt[0]}
                  y={cell.numberAt[1] + centred(NUMBER_SIZE)}
                  fontSize={NUMBER_SIZE}
                  fontFamily={numberFont}
                  fill={c.textMuted}
                  textAnchor="middle"
                >
                  {String(cell.number)}
                </SvgText>
                {rows.length > 0 && (
                  <SvgText x={cell.center[0]} y={top} fontSize={LABEL_SIZE} fontFamily={labelFont} fill={first ? c.onAccentSoft : c.text} textAnchor="middle">
                    {rows.map((row, i) => (
                      <TSpan key={i} x={cell.center[0]} dy={i === 0 ? 0 : LINE}>
                        {row.join(' ')}
                      </TSpan>
                    ))}
                  </SvgText>
                )}
              </G>
            );
          })}
          {style === 'south' && (
            <SvgText x={CHART_SIZE / 2} y={CHART_SIZE / 2 + centred(15)} fontSize={15} fontFamily={labelFont} fill={c.textMuted} textAnchor="middle">
              {title}
            </SvgText>
          )}
        </Svg>
      </View>
      {/* Same words as the image's name, so screen readers skip the visible copy. */}
      <AppText variant="bodySm" tone="muted" aria-hidden>
        {caption}
      </AppText>
    </View>
  );
}
