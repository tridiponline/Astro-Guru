'use client';

import type { Panchang, LimbSpan, Quality } from '@astro-guru/astrology-engine';
import { useAppStore } from '@/lib/store';
import { useRangeFormatter, useT, useTimeFormatter } from '@/lib/i18n';

const QUALITY_ICON: Record<Quality, string> = { auspicious: '✓', neutral: '•', inauspicious: '!' };

export function QualityBadge({ quality }: { quality: Quality }) {
  const t = useT();
  return (
    <span className={`badge badge--${quality}`}>
      <span aria-hidden="true">{QUALITY_ICON[quality]}</span>
      {t(`quality.${quality}`)}
    </span>
  );
}

function isNow(start: string, end: string, nowMs: number | null): boolean {
  return nowMs !== null && Date.parse(start) <= nowMs && nowMs < Date.parse(end);
}

function SpanList({ spans, ns, fmt, extra }: { spans: LimbSpan<string>[]; ns: string; fmt: (iso: string) => string; extra?: (s: LimbSpan<string>) => string }) {
  const t = useT();
  return (
    <ul className="span-list">
      {spans.map((s) => (
        <li key={`${s.key}-${s.start}`}>
          <span className="span-name">{t(`${ns}.${s.key}`)}</span>
          {extra ? <span className="muted"> {extra(s)}</span> : null}{' '}
          <span className="span-time">{t('common.until', { time: fmt(s.end) })}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Presentation of one computed Panchang. All times are shown in the place's
 * zone, with "(next day)" markers relative to the Panchang date. Limbs that
 * began before sunrise are listed from sunrise ("until …").
 */
export function PanchangView({ p, nowMs }: { p: Panchang; nowMs: number | null }) {
  const t = useT();
  const fmt = useTimeFormatter(p.timeZone, p.date);
  const fmtRange = useRangeFormatter(p.timeZone, p.date);
  const monthSystem = useAppStore((s) => s.preferences.lunarMonthSystem);
  const month = p.lunarMonth[monthSystem];
  const sunriseMs = p.sun.sunrise ? Date.parse(p.sun.sunrise) : null;
  const nextSunriseMs = p.sun.nextSunrise ? Date.parse(p.sun.nextSunrise) : null;
  const inDay = <T extends { end: string; start: string }>(list: T[]) =>
    sunriseMs === null || nextSunriseMs === null ? list : list.filter((s) => Date.parse(s.end) > sunriseMs && Date.parse(s.start) < nextSunriseMs);

  const currentPeriods = p.periods.filter((x) => isNow(x.start, x.end, nowMs));

  return (
    <div className="stack">
      {p.warnings.length > 0 && (
        <div className="notice" role="note">
          <ul className="plain-list stack">
            {p.warnings.map((w) => (
              <li key={w}>{t(`panchangWarning.${w}`)}</li>
            ))}
          </ul>
        </div>
      )}

      {currentPeriods.length > 0 && (
        <p className="notice" aria-live="polite">
          <strong>{t('ui.now')}:</strong> {currentPeriods.map((c) => t(`period.${c.key}`)).join(', ')}
        </p>
      )}

      <div className="grid">
        <section className="card" aria-labelledby="sec-limbs">
          <h2 id="sec-limbs">{t('ui.panchang')}</h2>
          <dl className="facts">
            <dt>{t('term.vara')}</dt>
            <dd>{t(`vara.${p.vara.key}`)}</dd>
            <dt>{t('term.tithi')}</dt>
            <dd>
              <SpanList spans={inDay(p.tithi)} ns="tithi" fmt={fmt} extra={(s) => `(${t(`paksha.${(s as Panchang['tithi'][number]).paksha}`)})`} />
            </dd>
            <dt>{t('term.nakshatra')}</dt>
            <dd>
              <SpanList spans={inDay(p.nakshatra)} ns="nakshatra" fmt={fmt} />
            </dd>
            <dt>{t('term.yoga')}</dt>
            <dd>
              <SpanList spans={inDay(p.yoga)} ns="yoga" fmt={fmt} />
            </dd>
            <dt>{t('term.karana')}</dt>
            <dd>
              <SpanList spans={inDay(p.karana)} ns="karana" fmt={fmt} />
            </dd>
          </dl>
        </section>

        <section className="card card--night" aria-labelledby="sec-sun">
          <h2 id="sec-sun">{t('ui.sunAndMoon')}</h2>
          <dl className="facts">
            <dt>{t('term.sunrise')}</dt>
            <dd className="span-time">{fmt(p.sun.sunrise)}</dd>
            <dt>{t('term.sunset')}</dt>
            <dd className="span-time">{fmt(p.sun.sunset)}</dd>
            <dt>{t('term.moonrise')}</dt>
            <dd className="span-time">{p.moon.moonrise ? fmt(p.moon.moonrise) : t('ui.noMoonEvent')}</dd>
            <dt>{t('term.moonset')}</dt>
            <dd className="span-time">{p.moon.moonset ? fmt(p.moon.moonset) : t('ui.noMoonEvent')}</dd>
            <dt>{t('term.moonSign')}</dt>
            <dd>
              <SpanList spans={inDay(p.moonSign)} ns="rashi" fmt={fmt} />
            </dd>
            <dt>{t('term.sunSign')}</dt>
            <dd>{t(`rashi.${p.sunSign[p.sunSign.length - 1]!.key}`)}</dd>
          </dl>
        </section>

        <section className="card" aria-labelledby="sec-cal">
          <h2 id="sec-cal">{t('ui.hinduCalendar')}</h2>
          <dl className="facts">
            <dt>
              {t('term.lunarMonth')} ({t(`term.${monthSystem}`)})
            </dt>
            <dd>
              {month.adhika ? `${t('term.adhika')} ` : ''}
              {t(`month.${month.key}`)}
            </dd>
            <dt>{t('term.paksha')}</dt>
            <dd>{t(`paksha.${p.tithi[0]!.paksha}`)}</dd>
            <dt>{t('term.vikramSamvat')}</dt>
            <dd>{p.samvat.vikram}</dd>
            <dt>{t('term.shakaSamvat')}</dt>
            <dd>{p.samvat.shaka}</dd>
            <dt>{t('term.ritu')}</dt>
            <dd>{t(`ritu.${p.ritu}`)}</dd>
            <dt>{t('term.ayana')}</dt>
            <dd>{t(`ayana.${p.ayana}`)}</dd>
          </dl>
        </section>
      </div>

      {p.periods.length > 0 && (
        <section className="card" aria-labelledby="sec-periods">
          <h2 id="sec-periods">{t('term.periods')}</h2>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">{t('ui.period')}</th>
                  <th scope="col">{t('ui.time')}</th>
                  <th scope="col">{t('ui.guidance')}</th>
                </tr>
              </thead>
              <tbody>
                {p.periods.map((x) => {
                  const now = isNow(x.start, x.end, nowMs);
                  return (
                    <tr key={`${x.key}-${x.start}`} className={now ? 'is-now' : undefined}>
                      <th scope="row">
                        {t(`period.${x.key}`)}
                        {x.note ? <div className="field__hint">{t(`periodNote.${x.note}`)}</div> : null}
                      </th>
                      <td className="span-time">{fmtRange(x.start, x.end)}</td>
                      <td>
                        <div className="row">
                          <QualityBadge quality={x.quality} />
                          {now ? <span className="badge badge--now">{t('ui.now')}</span> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {p.choghadiya.length > 0 && (
        <section className="card" aria-labelledby="sec-chog">
          <h2 id="sec-chog">{t('term.choghadiya')}</h2>
          <div className="grid">
            {/* A polar day with no next sunrise has daytime Choghadiya only. */}
            {(['day', 'night'] as const).filter((part) => p.choghadiya.some((c) => c.part === part)).map((part) => (
              <div className="table-wrap" key={part}>
                <table>
                  <caption>{t(`term.${part}`)}</caption>
                  <tbody>
                    {p.choghadiya
                      .filter((c) => c.part === part)
                      .map((c) => {
                        const now = isNow(c.start, c.end, nowMs);
                        return (
                          <tr key={c.start} className={now ? 'is-now' : undefined}>
                            <th scope="row">{t(`choghadiya.${c.key}`)}</th>
                            <td className="span-time">{fmtRange(c.start, c.end)}</td>
                            <td>
                              <QualityBadge quality={c.quality} />
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </section>
      )}

      {p.hora.length > 0 && (
        <section className="card">
          <details>
            <summary>{t('term.hora')}</summary>
            <div className="table-wrap">
              <table>
                <tbody>
                  {p.hora.map((h) => (
                    <tr key={h.number} className={isNow(h.start, h.end, nowMs) ? 'is-now' : undefined}>
                      <td>{h.number}</td>
                      <th scope="row">{t(`graha.${h.lord}`)}</th>
                      <td className="span-time">{fmtRange(h.start, h.end)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      )}

      <section className="card">
        <details>
          <summary>{t('common.showMethod')}</summary>
          <ul>
            <li>{t('method.ayanamsa', { system: 'Lahiri', value: p.method.ayanamsa.dms })}</li>
            <li>{t(p.method.riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter')}</li>
            <li>{t('method.day')}</li>
            <li>{t('method.ephemeris', { name: p.method.ephemeris })}</li>
            <li>{t('method.verified')}</li>
            <li>{t('glossary.amantaPurnimanta')}</li>
          </ul>
          <p className="muted">
            {p.location.latitude.toFixed(4)}°, {p.location.longitude.toFixed(4)}° · {p.timeZone}
          </p>
        </details>
      </section>
    </div>
  );
}
