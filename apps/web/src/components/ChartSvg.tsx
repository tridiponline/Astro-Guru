'use client';

import { useId } from 'react';
import type { RashiKey } from '@astro-guru/astrology-engine';
import { CHART_SIZE, chartCells, labelRows, type ChartPlacement, type ChartStyle } from '@astro-guru/domain';
import { useT } from '@/lib/i18n';

const LINE = 15;

/**
 * North or South Indian chart drawn from the shared geometry. The drawing is
 * one image to assistive technology; its caption points to the positions
 * table, which carries the same information as text.
 */
export function ChartSvg({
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
  /** Write the ascendant marker in the 1st house (D1/D9; not the Moon chart). */
  markFirstHouse: boolean;
}) {
  const t = useT();
  const captionId = useId();
  const cells = chartCells(style, firstRashi, placements);
  const caption = t('kundli.chartCaption', { chart: title, style: t(`kundli.chartStyleOption.${style}`) });

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${CHART_SIZE} ${CHART_SIZE}`} role="img" aria-labelledby={captionId} className="chart__svg">
        <rect x="0.5" y="0.5" width={CHART_SIZE - 1} height={CHART_SIZE - 1} className="chart__frame" />
        {cells.map((c) => {
          const labels = [
            ...(markFirstHouse && c.isFirstHouse ? [t('kundli.ascendantShort')] : []),
            ...c.grahas.map((g) => `${t(`grahaShort.${g.graha}`)}${g.retrograde ? `(${t('kundli.retrogradeShort')})` : ''}`),
          ];
          const rows = labelRows(labels, 2);
          const top = c.center[1] - ((rows.length - 1) * LINE) / 2;
          return (
            <g key={c.rashi} data-rashi={c.rashi} className={c.isFirstHouse ? 'chart__cell chart__cell--first' : 'chart__cell'}>
              <polygon points={c.polygon.map((p) => p.join(',')).join(' ')} />
              <text x={c.numberAt[0]} y={c.numberAt[1]} className="chart__number" textAnchor="middle" dominantBaseline="middle">
                {c.number}
              </text>
              <text x={c.center[0]} y={top} className="chart__labels" textAnchor="middle" dominantBaseline="middle">
                {rows.map((row, i) => (
                  <tspan key={i} x={c.center[0]} dy={i === 0 ? 0 : LINE}>
                    {row.join(' ')}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
        {style === 'south' && (
          <text x={CHART_SIZE / 2} y={CHART_SIZE / 2} className="chart__title" textAnchor="middle" dominantBaseline="middle">
            {title}
          </text>
        )}
      </svg>
      <figcaption id={captionId} className="chart__caption t-body-sm">
        {caption}
      </figcaption>
    </figure>
  );
}
