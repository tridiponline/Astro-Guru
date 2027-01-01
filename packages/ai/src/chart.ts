import type { DashaPeriod, Kundli, SiderealPoint } from '@astro-guru/astrology-engine';
import type { ChartContext } from './schemas';

/** Year and month of a local ISO timestamp: dasha dates are shared to the month. */
const month = (iso: string) => iso.slice(0, 7);
const period = (p: DashaPeriod) => ({ lord: p.lord, start: month(p.start), end: month(p.end) });
/** Whole degrees within the sign (cut, not rounded, so the sign never changes); see ChartContextSchema. */
const point = (p: SiderealPoint) => ({ rashi: p.rashi, degreeInSign: Math.floor(p.degreeInSign), nakshatra: p.nakshatra, pada: p.pada, navamsa: p.navamsa });

function containing(periods: readonly DashaPeriod[], nowMs: number): DashaPeriod | null {
  return periods.find((p) => Date.parse(p.start) <= nowMs && nowMs < Date.parse(p.end)) ?? null;
}

/**
 * Reduces an engine Kundli to the chart context the companion may see. Runs
 * on the device, and only when the person chooses to share a chart: the
 * result carries no name, birth date, time or place, and its positions are
 * whole degrees and its dasha dates months. The birth date and time can still
 * be worked out from the positions to within minutes, which the screens say.
 */
export function chartContextFromKundli(k: Kundli, nowMs: number): ChartContext {
  const houses = k.houses ?? k.chandra.houses;
  let dasha: ChartContext['dasha'] = null;
  if (k.dasha) {
    const maha = containing(k.dasha.mahadashas, nowMs);
    const antar = maha ? containing(maha.antardashas ?? [], nowMs) : null;
    dasha = {
      moonNakshatra: k.dasha.moonNakshatra,
      mahadashas: k.dasha.mahadashas.map(period),
      current: maha ? { mahadasha: period(maha), antardasha: antar ? period(antar) : null } : null,
    };
  }
  return {
    timeKnown: k.birth.timeKnown,
    ascendant: k.ascendant ? point(k.ascendant) : null,
    grahas: k.grahas.map((g) => ({ ...point(g), graha: g.graha, house: g.house, retrograde: g.retrograde })),
    housesFrom: k.houses ? 'ascendant' : 'moon',
    houses: houses.map((h) => ({ number: h.number, rashi: h.rashi, lord: h.lord, grahas: [...h.grahas] })),
    moonDayRange: k.moonDayRange ? { rashis: [...k.moonDayRange.rashis], nakshatras: [...k.moonDayRange.nakshatras] } : null,
    dasha,
    warnings: [...k.warnings],
    method: { nodes: k.method.nodes, dashaYearDays: k.method.dasha.yearDays },
  };
}
