'use client';

import type { Panchang } from '@astro-guru/astrology-engine';
import { useAppStore } from '@/lib/store';
import { useT } from '@/lib/i18n';
import { GlanceCard } from './today/GlanceCard';
import { LimbGrid } from './today/LimbGrid';
import { SkyPanel } from './today/SkyPanel';
import { Card, DayNightTabs, MethodPanel, NowBadge, QualityBadge, Section, SectionDisclosure, TimeRange } from './ui';

export { QualityBadge };

function isNow(start: string, end: string, nowMs: number | null): boolean {
  return nowMs !== null && Date.parse(start) <= nowMs && nowMs < Date.parse(end);
}

/**
 * Presentation of one computed Panchang (docs/DESIGN.md §4.1). All times are
 * shown in the place's zone, with "(next day)" markers relative to the
 * Panchang date.
 *
 * `prev` is the previous day's Panchang, passed only when the day shown is
 * today and it is still before sunrise (the night Choghadiya and Hora then
 * come from the day before).
 */
export function PanchangView({ p, nowMs, prev }: { p: Panchang; nowMs: number | null; prev?: Panchang | null }) {
  const t = useT();
  const monthSystem = useAppStore((s) => s.preferences.lunarMonthSystem);
  const month = p.lunarMonth[monthSystem];
  // Limbs are shown as the engine lists them: every value in force during the
  // Panchang's day. Not clipped to sunrise → next sunrise, because on polar
  // transition dates that day runs on to where the next date's Panchang starts.
  const sunriseMs = p.sun.sunrise ? Date.parse(p.sun.sunrise) : null;
  const sunsetMs = p.sun.sunset ? Date.parse(p.sun.sunset) : null;

  // The tab that contains now on today; otherwise the day.
  const initialPart: 'day' | 'night' =
    nowMs !== null && sunriseMs !== null && (nowMs < sunriseMs || (sunsetMs !== null && nowMs >= sunsetMs)) ? 'night' : 'day';
  const range = (start: string | null, end: string | null) =>
    start && end ? <TimeRange start={start} end={end} referenceDate={p.date} timeZone={p.timeZone} /> : null;
  const captions = { day: range(p.sun.sunrise, p.sun.sunset), night: range(p.sun.sunset, p.sun.nextSunrise) };

  // A polar day with no next sunrise has daytime Choghadiya and Hora only.
  const has = (list: readonly { part: 'day' | 'night' }[], part: 'day' | 'night') => list.some((x) => x.part === part);

  const choghadiyaTable = (part: 'day' | 'night') => (
    // Explicit roles keep table semantics when the rows are drawn as a list.
    <table className="rtable rtable--list rtable--periods" role="table" aria-label={`${t('term.choghadiya')} · ${t(`term.${part}`)}`}>
      <thead role="rowgroup">
        <tr role="row">
          <th scope="col" role="columnheader" data-col="name">
            {t('term.choghadiya')}
          </th>
          <th scope="col" role="columnheader" data-col="time">
            {t('ui.time')}
          </th>
          <th scope="col" role="columnheader" data-col="badge">
            {t('ui.guidance')}
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {p.choghadiya
          .filter((c) => c.part === part)
          .map((c) => {
            const now = isNow(c.start, c.end, nowMs);
            return (
              <tr key={c.start} role="row" className={now ? 'is-now' : undefined}>
                <th scope="row" role="rowheader" data-col="name">
                  {t(`choghadiya.${c.key}`)}
                </th>
                <td role="cell" data-col="time">
                  <TimeRange start={c.start} end={c.end} referenceDate={p.date} timeZone={p.timeZone} />
                </td>
                <td role="cell" data-col="badge">
                  <QualityBadge quality={c.quality} />
                  {now ? <NowBadge /> : null}
                </td>
              </tr>
            );
          })}
      </tbody>
    </table>
  );

  const horaTable = (part: 'day' | 'night') => (
    <table className="rtable rtable--hora" role="table" aria-label={`${t('term.hora')} · ${t(`term.${part}`)}`}>
      <thead role="rowgroup">
        <tr role="row">
          <th scope="col" role="columnheader" data-col="num">
            #
          </th>
          <th scope="col" role="columnheader" data-col="name">
            {t('term.lord')}
          </th>
          <th scope="col" role="columnheader" data-col="time">
            {t('ui.time')}
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup">
        {p.hora
          .filter((h) => h.part === part)
          .map((h) => {
            const now = isNow(h.start, h.end, nowMs);
            return (
              <tr key={h.number} role="row" className={now ? 'is-now' : undefined}>
                <td role="cell" data-col="num">
                  {h.number}
                </td>
                <th scope="row" role="rowheader" data-col="name">
                  {t(`graha.${h.lord}`)}
                  {now ? <NowBadge /> : null}
                </th>
                <td role="cell" data-col="time">
                  <TimeRange start={h.start} end={h.end} referenceDate={p.date} timeZone={p.timeZone} />
                </td>
              </tr>
            );
          })}
      </tbody>
    </table>
  );

  return (
    <>
      <div className="today-top">
        <GlanceCard p={p} nowMs={nowMs} prev={prev} />
        <SkyPanel p={p} />
      </div>

      <Section id="sec-limbs" title={t('ui.panchang')}>
        <div className="limbs-layout">
          <LimbGrid p={p} />
          <Card variant="quiet" className="hindu-calendar" as="section" aria-labelledby="sec-cal">
            <h3 id="sec-cal" className="t-subsection">
              {t('ui.hinduCalendar')}
            </h3>
            <dl className="facts">
              <div>
                <dt className="t-eyebrow">
                  {t('term.lunarMonth')} ({t(`term.${monthSystem}`)})
                </dt>
                <dd>
                  {month.adhika ? `${t('term.adhika')} ` : ''}
                  {t(`month.${month.key}`)}
                </dd>
              </div>
              <div>
                <dt className="t-eyebrow">{t('term.paksha')}</dt>
                <dd>{t(`paksha.${p.tithi[0]!.paksha}`)}</dd>
              </div>
              <div>
                <dt className="t-eyebrow">{t('term.vikramSamvat')}</dt>
                <dd className="tabular">{p.samvat.vikram}</dd>
              </div>
              <div>
                <dt className="t-eyebrow">{t('term.shakaSamvat')}</dt>
                <dd className="tabular">{p.samvat.shaka}</dd>
              </div>
              <div>
                <dt className="t-eyebrow">{t('term.ritu')}</dt>
                <dd>{t(`ritu.${p.ritu}`)}</dd>
              </div>
              <div>
                <dt className="t-eyebrow">{t('term.ayana')}</dt>
                <dd>{t(`ayana.${p.ayana}`)}</dd>
              </div>
              <div>
                <dt className="t-eyebrow">{t('term.ayanaSidereal')}</dt>
                <dd>{t(`ayana.${p.ayanaSidereal}`)}</dd>
              </div>
            </dl>
          </Card>
        </div>
      </Section>

      {(p.periods.length > 0 || p.choghadiya.length > 0) && (
        <div className="layout-split">
          {p.periods.length > 0 && (
            <Section id="sec-periods" title={t('term.periods')}>
              <Card padding="flush">
                <div className="rtable-wrap">
                  {/* Explicit roles keep table semantics in list mode. */}
                  <table className="rtable rtable--list rtable--periods" role="table" aria-labelledby="sec-periods-title">
                    <thead role="rowgroup">
                      <tr role="row">
                        <th scope="col" role="columnheader" data-col="name">
                          {t('ui.period')}
                        </th>
                        <th scope="col" role="columnheader" data-col="time">
                          {t('ui.time')}
                        </th>
                        <th scope="col" role="columnheader" data-col="badge">
                          {t('ui.guidance')}
                        </th>
                      </tr>
                    </thead>
                    <tbody role="rowgroup">
                      {p.periods.map((x) => {
                        const now = isNow(x.start, x.end, nowMs);
                        return (
                          <tr key={`${x.key}-${x.start}`} role="row" className={now ? 'is-now' : undefined}>
                            <th scope="row" role="rowheader" data-col="name">
                              {t(`period.${x.key}`)}
                              {x.note ? <span className="rtable__note">{t(`periodNote.${x.note}`)}</span> : null}
                            </th>
                            <td role="cell" data-col="time">
                              <TimeRange start={x.start} end={x.end} referenceDate={p.date} timeZone={p.timeZone} />
                            </td>
                            <td role="cell" data-col="badge">
                              <QualityBadge quality={x.quality} />
                              {now ? <NowBadge /> : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </Section>
          )}
          {p.choghadiya.length > 0 && (
            <Section id="sec-chog" title={t('term.choghadiya')}>
              <Card padding="flush">
                <div className="rtable-wrap tabs--flush">
                  <DayNightTabs
                    key={`${p.date}-${initialPart}`}
                    label={t('term.choghadiya')}
                    initial={initialPart}
                    captions={captions}
                    day={has(p.choghadiya, 'day') ? choghadiyaTable('day') : null}
                    night={has(p.choghadiya, 'night') ? choghadiyaTable('night') : null}
                  />
                </div>
              </Card>
            </Section>
          )}
        </div>
      )}

      {p.hora.length > 0 && (
        <Card padding="flush" className="hora-card">
          <SectionDisclosure id="sec-hora" title={t('term.hora')} summary={t('ui.horaSummary')} className="disclosure--flush-body">
            <div className="rtable-wrap tabs--flush">
              <DayNightTabs
                key={`${p.date}-${initialPart}`}
                label={t('term.hora')}
                initial={initialPart}
                captions={captions}
                day={has(p.hora, 'day') ? horaTable('day') : null}
                night={has(p.hora, 'night') ? horaTable('night') : null}
              />
            </div>
          </SectionDisclosure>
        </Card>
      )}

      <MethodPanel
        id="sec-method"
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
      />
    </>
  );
}
