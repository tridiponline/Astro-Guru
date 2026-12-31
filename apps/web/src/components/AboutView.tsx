'use client';

import { ENGINE_EPHEMERIS, formatDms, trueAyanamsa } from '@astro-guru/astrology-engine';
import { useAppStore } from '@/lib/store';
import { useT } from '@/lib/i18n';
import { useNow } from '@/lib/useNow';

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
    <div className="stack">
      <div>
        <h1>{t('ui.aboutTitle')}</h1>
        <p className="lede">{t('ui.aboutLede')}</p>
      </div>

      <section className="card" aria-labelledby="about-method">
        <h2 id="about-method">{t('about.methodHeading')}</h2>
        <ul>
          <li>
            {t('method.ayanamsa', { system: 'Lahiri', value: nowMs === null ? '…' : formatDms(trueAyanamsa(nowMs)) })}
          </li>
          <li>{t(riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter')}</li>
          <li>{t('method.day')}</li>
          <li>{t('method.ephemeris', { name: ENGINE_EPHEMERIS })}</li>
        </ul>
      </section>

      <section className="card" aria-labelledby="about-accuracy">
        <h2 id="about-accuracy">{t('about.accuracyHeading')}</h2>
        <ul>
          <li>{t('about.accuracySun')}</li>
          <li>{t('about.accuracyLimbs')}</li>
          <li>{t('about.accuracyPlanets')}</li>
        </ul>
        <p className="muted">{t('about.accuracyTests')}</p>
      </section>

      <section className="card" aria-labelledby="about-tradition">
        <h2 id="about-tradition">{t('about.traditionHeading')}</h2>
        <p>{t('about.traditionText')}</p>
        <p>{t('disclaimer.observance')}</p>
        <h3>{t('about.notShownHeading')}</h3>
        <p>{t('about.notShownText')}</p>
      </section>

      <section className="card" aria-labelledby="about-privacy">
        <h2 id="about-privacy">{t('about.privacyHeading')}</h2>
        <p>{t('about.privacyText')}</p>
      </section>

      <section className="card" aria-labelledby="about-glossary">
        <h2 id="about-glossary">{t('about.glossaryHeading')}</h2>
        <dl className="glossary">
          {GLOSSARY.map((g) => (
            <div key={g.key}>
              <dt>{g.label.map((l) => t(l)).join(' / ')}</dt>
              <dd>{t(`glossary.${g.key}`)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
