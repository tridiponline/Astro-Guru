'use client';

import type { LimbSpan, Panchang } from '@astro-guru/astrology-engine';
import { useT, useTimeFormatter } from '@/lib/i18n';
import { Card, Until } from '../ui';

function Limb({
  term,
  spans,
  ns,
  fmt,
  extra,
}: {
  term: string;
  spans: LimbSpan<string>[];
  ns: string;
  fmt: (iso: string) => string;
  extra?: (s: LimbSpan<string>) => string;
}) {
  const t = useT();
  return (
    <div className="limb">
      <dt className="limb__term t-eyebrow">{t(term)}</dt>
      <dd className="limb__value">
        {spans.map((s, i) =>
          i === 0 ? (
            <div key={`${s.key}-${s.start}`} className="limb__first">
              <span className="limb__name t-subsection">{t(`${ns}.${s.key}`)}</span>
              {extra ? <span className="limb__extra"> {extra(s)}</span> : null}
              <Until className="limb__until t-data" iso={s.end} time={fmt(s.end)} />
            </div>
          ) : (
            <div key={`${s.key}-${s.start}`} className="limb__more">
              <span className="limb__more-name">{t(`${ns}.${s.key}`)}</span>
              {extra ? <span className="limb__extra"> {extra(s)}</span> : null}{' '}
              <Until className="limb__until" iso={s.end} time={fmt(s.end)} />
            </div>
          ),
        )}
      </dd>
    </div>
  );
}

/** The five limbs: weekday across the top, then tithi, nakshatra, yoga and karana. */
export function LimbGrid({ p, inDay }: { p: Panchang; inDay: <T extends { start: string; end: string }>(list: T[]) => T[] }) {
  const t = useT();
  const fmt = useTimeFormatter(p.timeZone, p.date);
  return (
    <Card padding="flush" className="limbs-card">
      <dl className="limbs">
        <div className="limb limb--wide">
          <dt className="limb__term t-eyebrow">{t('term.vara')}</dt>
          <dd className="limb__value">
            <span className="limb__name t-subsection">{t(`vara.${p.vara.key}`)}</span>
          </dd>
        </div>
        <Limb term="term.tithi" spans={inDay(p.tithi)} ns="tithi" fmt={fmt} extra={(s) => `(${t(`paksha.${(s as Panchang['tithi'][number]).paksha}`)})`} />
        <Limb term="term.nakshatra" spans={inDay(p.nakshatra)} ns="nakshatra" fmt={fmt} />
        <Limb term="term.yoga" spans={inDay(p.yoga)} ns="yoga" fmt={fmt} />
        <Limb term="term.karana" spans={inDay(p.karana)} ns="karana" fmt={fmt} />
      </dl>
    </Card>
  );
}
