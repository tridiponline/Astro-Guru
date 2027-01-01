'use client';

import type { Panchang } from '@astro-guru/astrology-engine';
import { glance, type GlanceEvent, type GlanceItem } from '@astro-guru/domain';
import { formatDuration } from '@astro-guru/i18n';
import { useLocale, useT, useTimeFormatter } from '@/lib/i18n';
import { Notice, QualityBadge, TimeRange, Until } from '../ui';

/**
 * "At a glance": what is in force now, what changes next and the day's key
 * times (docs/DESIGN.md §4.1). Only today shows Now and Next.
 */
export function GlanceCard({ p, nowMs, prev }: { p: Panchang; nowMs: number | null; prev?: Panchang | null }) {
  const t = useT();
  const locale = useLocale();
  const fmt = useTimeFormatter(p.timeZone, p.date);
  const g = glance(p, nowMs, prev);

  const itemName = (x: GlanceItem) =>
    x.kind === 'period'
      ? t(`period.${x.key}`)
      : x.kind === 'choghadiya'
        ? t('glance.choghadiyaName', { name: t(`choghadiya.${x.key}`) })
        : t('glance.horaName', { graha: t(`graha.${x.key}`) });

  const eventText = (e: GlanceEvent) => {
    if (!('edge' in e)) return t(`term.${e.kind}`);
    const name =
      e.kind === 'period'
        ? t(`period.${e.key}`)
        : e.kind === 'choghadiya'
          ? t('glance.choghadiyaName', { name: t(`choghadiya.${e.key}`) })
          : e.kind === 'tithi'
            ? `${e.paksha ? `${t(`paksha.${e.paksha}`)} ` : ''}${t(`tithi.${e.key}`)}`
            : t(`nakshatra.${e.key}`);
    return t(e.edge === 'begins' ? 'glance.begins' : 'glance.ends', { name });
  };

  const minutesToNext = g.next && nowMs !== null ? Math.max(1, Math.round((Date.parse(g.next.at) - nowMs) / 60_000)) : null;

  return (
    <section className="glance card" aria-labelledby="glance-title">
      <h2 id="glance-title" className="visually-hidden">
        {t('glance.title')}
      </h2>
      {/* Polar dates: one note for each day boundary that does not exist. */}
      {p.warnings.length > 0 && (
        <Notice tone="attention">
          <ul className="plain-list stack">
            {p.warnings.map((w) => (
              <li key={w}>{t(`panchangWarning.${w}`)}</li>
            ))}
          </ul>
        </Notice>
      )}
      {/* A tithi boundary within the engine's measured error of a sunrise (audit CALC-8): guidance, not an alarm. */}
      {p.nearBoundary.map((f) => (
        <Notice key={f.key}>{t(`nearBoundary.${f.key}`, { seconds: f.marginSeconds, budget: f.budgetSeconds })}</Notice>
      ))}

      {g.now.length > 0 && (
        <div className="glance__group">
          <h3 className="glance__label t-eyebrow">{t('ui.now')}</h3>
          <ul className="glance__list" aria-live="polite">
            {g.now.map((x) =>
              x.kind === 'hora' ? (
                <li key={`${x.kind}-${x.start}`} className="glance__item glance__item--hora">
                  <span className="glance__hora">{itemName(x)}</span>{' '}
                  <Until className="glance__until t-data" iso={x.end} time={fmt(x.end)} />
                </li>
              ) : (
                <li key={`${x.kind}-${x.key}-${x.start}`} className="glance__item">
                  <div className="glance__item-head">
                    <span className="glance__name t-subsection">{itemName(x)}</span>
                    {x.quality && <QualityBadge quality={x.quality} />}
                  </div>
                  <Until className="glance__until t-data" iso={x.end} time={fmt(x.end)} />
                  {x.note && <span className="glance__note t-body-sm">{t(`periodNote.${x.note}`)}</span>}
                </li>
              ),
            )}
          </ul>
        </div>
      )}

      {g.next && (
        <div className="glance__group">
          <h3 className="glance__label t-eyebrow">{t('glance.next')}</h3>
          <p className="glance__next">
            <time className="t-data-lg" dateTime={g.next.at}>
              {fmt(g.next.at)}
            </time>
            {minutesToNext !== null && <span className="glance__in"> · {t('glance.in', { duration: formatDuration(minutesToNext, locale) })}</span>}
          </p>
          <ul className="glance__events">
            {g.next.events.slice(0, 3).map((e, i) => (
              <li key={i} className="glance__event">
                <span>{eventText(e)}</span>
                {'edge' in e && e.edge === 'begins' && e.quality && (e.kind === 'period' || e.kind === 'choghadiya') && <QualityBadge quality={e.quality} />}
              </li>
            ))}
          </ul>
        </div>
      )}

      {g.keyTimes.length > 0 && (
        <div className="glance__group">
          <h3 className="glance__label t-eyebrow">{t('glance.keyTimes')}</h3>
          <ul className="glance__keytimes">
            {g.keyTimes.map((x) => (
              <li key={`${x.key}-${x.start}`} className="glance__keytime">
                <span className="glance__keytime-name">{t(`period.${x.key}`)}</span>
                <TimeRange className="glance__keytime-time t-data" start={x.start} end={x.end} referenceDate={p.date} timeZone={p.timeZone} />
                <span className="glance__keytime-badge">
                  <QualityBadge quality={x.quality} />
                </span>
                {x.note && <span className="glance__note t-body-sm">{t(`periodNote.${x.note}`)}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
