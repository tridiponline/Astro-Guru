'use client';

import { ENGINE_EPHEMERIS, formatDms, trueAyanamsa } from '@astro-guru/astrology-engine';
import { useAppStore } from '@/lib/store';
import { useT } from '@/lib/i18n';
import { useNow } from '@/lib/useNow';
import { Icon } from './icons';
import { Notice, PageHeader } from './ui';

/** Glossary entries with the label they are shown under. */
const GLOSSARY: ReadonlyArray<{ key: string; label: string[] }> = [
  { key: 'tithi', label: ['term.tithi'] },
  { key: 'nakshatra', label: ['term.nakshatra'] },
  { key: 'yoga', label: ['term.yoga'] },
  { key: 'karana', label: ['term.karana'] },
  { key: 'rahuKaal', label: ['period.rahu-kaal'] },
  { key: 'choghadiya', label: ['term.choghadiya'] },
  { key: 'hora', label: ['term.hora'] },
  { key: 'abhijit', label: ['period.abhijit-muhurta'] },
  { key: 'brahmaMuhurta', label: ['period.brahma-muhurta'] },
  { key: 'ayanamsa', label: ['term.ayanamsa'] },
  { key: 'amantaPurnimanta', label: ['term.amanta', 'term.purnimanta'] },
  { key: 'adhika', label: ['term.adhika'] },
];

export function AboutView() {
  const t = useT();
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const nowMs = useNow();

  return (
    <>
      <PageHeader title={t('ui.aboutTitle')} lede={t('ui.aboutLede')} />
      <article className="about">
        <section className="about__section" aria-labelledby="about-method">
          <h2 id="about-method" className="t-section">
            {t('about.methodHeading')}
          </h2>
          <ul className="about__list">
            <li>
              {t('method.ayanamsa', { system: 'Lahiri', value: nowMs === null ? '…' : formatDms(trueAyanamsa(nowMs)) })}
            </li>
            <li>{t(riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter')}</li>
            <li>{t('method.day')}</li>
            <li>{t('method.ephemeris', { name: ENGINE_EPHEMERIS })}</li>
          </ul>
        </section>

        <section className="about__section" aria-labelledby="about-accuracy">
          <h2 id="about-accuracy" className="t-section">
            {t('about.accuracyHeading')}
          </h2>
          <ul className="about__checks">
            {(['about.accuracySun', 'about.accuracyLimbs', 'about.accuracyPlanets'] as const).map((k) => (
              <li key={k}>
                <Icon name="check" size={16} className="about__check" />
                <span>{t(k)}</span>
              </li>
            ))}
          </ul>
          <p className="t-body-sm muted">{t('about.accuracyTests')}</p>
        </section>

        <section className="about__section" aria-labelledby="about-tradition">
          <h2 id="about-tradition" className="t-section">
            {t('about.traditionHeading')}
          </h2>
          <p>{t('about.traditionText')}</p>
          <p>{t('disclaimer.observance')}</p>
          <Notice tone="info">
            <h3 className="notice__title">{t('about.notShownHeading')}</h3>
            <p>{t('about.notShownText')}</p>
          </Notice>
        </section>

        <section className="about__section" aria-labelledby="about-privacy">
          <h2 id="about-privacy" className="t-section">
            {t('about.privacyHeading')}
          </h2>
          <p>{t('about.privacyText')}</p>
        </section>

        <section className="about__section" aria-labelledby="about-glossary">
          <h2 id="about-glossary" className="t-section">
            {t('about.glossaryHeading')}
          </h2>
          <dl className="glossary">
            {GLOSSARY.map((g) => (
              <div key={g.key} className="glossary__pair">
                <dt>{g.label.map((l) => t(l)).join(' / ')}</dt>
                <dd>{t(`glossary.${g.key}`)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </article>
    </>
  );
}
