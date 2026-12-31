import type { DashaPeriod, Kundli, SiderealPoint } from '@astro-guru/astrology-engine';
import type { ChartContext } from './schemas';

const day = (iso: string) => iso.slice(0, 10);
/** Truncated to 0.0001° (0.36″), so the degree and minute stay exactly as the app shows them. */
const round4 = (x: number) => Math.floor(x * 10_000) / 10_000;
const period = (p: DashaPeriod) => ({ lord: p.lord, start: day(p.start), end: day(p.end) });
const point = (p: SiderealPoint) => ({ rashi: p.rashi, degreeInSign: round4(p.degreeInSign), nakshatra: p.nakshatra, pada: p.pada, navamsa: p.navamsa });

function containing(periods: readonly DashaPeriod[], nowMs: number): DashaPeriod | null {
  return periods.find((p) => Date.parse(p.start) <= nowMs && nowMs < Date.parse(p.end)) ?? null;
}

/**
 * Reduces an engine Kundli to the chart context the companion may see. Runs
 * on the device, and only when the person chooses to share a chart: the
 * result carries no name, birth date, time or place (dasha dates can still
 * hint at the birth date, which the screens say).
 */
export function chartContextFromKundli(k: Kundli, nowMs: number): ChartContext {
  const houses = k.houses ?? k.chandra.houses;
  let dasha: ChartContext['dasha'] = null;
  if (k.dasha) {
    const maha = containing(k.dasha.mahadashas, nowMs);
    const antar = maha ? containing(maha.antardashas ?? [], nowMs) : null;
    dasha = {
      moonNakshatra: k.dasha.moonNakshatra,
      balanceYears: Math.round(k.dasha.balanceYears * 100) / 100,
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
