'use client';

import type { LimbSpan, Panchang } from '@astro-guru/astrology-engine';
import { useT, useTimeFormatter } from '@/lib/i18n';
import { Icon, type IconName } from '../icons';
import { Until } from '../ui';

export function SpanList({ spans, ns, fmt }: { spans: LimbSpan<string>[]; ns: string; fmt: (iso: string) => string }) {
  const t = useT();
  return (
    <ul className="span-list">
      {spans.map((s) => (
        <li key={`${s.key}-${s.start}`}>
          <span className="span-name">{t(`${ns}.${s.key}`)}</span> <Until className="span-time" iso={s.end} time={fmt(s.end)} />
        </li>
      ))}
    </ul>
  );
}

/** Sunrise, sunset, moonrise and moonset on the night-sky panel, then the Moon and Sun signs. */
export function SkyPanel({ p, inDay }: { p: Panchang; inDay: <T extends { start: string; end: string }>(list: T[]) => T[] }) {
  const t = useT();
  const fmt = useTimeFormatter(p.timeZone, p.date);
  const times: Array<{ term: string; icon: IconName; iso: string | null; moon?: boolean }> = [
    { term: 'term.sunrise', icon: 'sunrise', iso: p.sun.sunrise },
    { term: 'term.sunset', icon: 'sunset', iso: p.sun.sunset },
    { term: 'term.moonrise', icon: 'moonrise', iso: p.moon.moonrise, moon: true },
    { term: 'term.moonset', icon: 'moonset', iso: p.moon.moonset, moon: true },
  ];
  return (
    <section className="sky" aria-labelledby="sec-sun">
      <h2 id="sec-sun" className="sky__title t-section">
        {t('ui.sunAndMoon')}
      </h2>
      <dl className="sky__times">
        {times.map((x) => (
          <div key={x.term} className="sky__time">
            <dt className="sky__term t-eyebrow">
              <Icon name={x.icon} size={16} />
              {t(x.term)}
            </dt>
            <dd className="sky__value t-data-lg">
              {x.iso ? <time dateTime={x.iso}>{fmt(x.iso)}</time> : x.moon ? <span className="t-body-sm">{t('ui.noMoonEvent')}</span> : fmt(null)}
            </dd>
          </div>
        ))}
      </dl>
      <hr className="sky__rule" />
      <dl className="sky__signs">
        <div className="sky__sign">
          <dt className="sky__term t-eyebrow">{t('term.moonSign')}</dt>
          <dd>
            <SpanList spans={inDay(p.moonSign)} ns="rashi" fmt={fmt} />
          </dd>
        </div>
        <div className="sky__sign">
          <dt className="sky__term t-eyebrow">{t('term.sunSign')}</dt>
          <dd>
            <span className="span-name">{t(`rashi.${p.sunSign[p.sunSign.length - 1]!.key}`)}</span>
          </dd>
        </div>
      </dl>
    </section>
  );
}
