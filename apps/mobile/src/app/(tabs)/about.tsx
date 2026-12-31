import { View } from 'react-native';
import { ENGINE_EPHEMERIS, formatDms, trueAyanamsa } from '@astro-guru/astrology-engine';
import { Body, Card, Heading, Screen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { useAppStore } from '@/lib/store';
import { space } from '@/lib/theme';
import { useNow } from '@/lib/useNow';

const GLOSSARY: readonly { key: string; label: string[] }[] = [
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

export default function AboutScreen() {
  const t = useT();
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const nowMs = useNow();
  return (
    <Screen>
      <Heading>{t('ui.aboutTitle')}</Heading>
      <Body muted>{t('ui.aboutLede')}</Body>
      <Card title={t('about.methodHeading')}>
        <Body>• {t('method.ayanamsa', { system: 'Lahiri', value: formatDms(trueAyanamsa(nowMs)) })}</Body>
        <Body>• {t(riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter')}</Body>
        <Body>• {t('method.day')}</Body>
        <Body>• {t('method.ephemeris', { name: ENGINE_EPHEMERIS })}</Body>
      </Card>
      <Card title={t('about.accuracyHeading')}>
        <Body>• {t('about.accuracySun')}</Body>
        <Body>• {t('about.accuracyLimbs')}</Body>
        <Body>• {t('about.accuracyPlanets')}</Body>
        <Body muted>{t('about.accuracyTests')}</Body>
      </Card>
      <Card title={t('about.traditionHeading')}>
        <Body>{t('about.traditionText')}</Body>
        <Body>{t('disclaimer.observance')}</Body>
        <Heading level={3}>{t('about.notShownHeading')}</Heading>
        <Body>{t('about.notShownText')}</Body>
      </Card>
      <Card title={t('about.privacyHeading')}>
        <Body>{t('about.privacyText')}</Body>
      </Card>
      <Card title={t('about.glossaryHeading')}>
        {GLOSSARY.map((g) => (
          <View key={g.key} style={{ gap: 2, marginBottom: space[2] }}>
            <Body style={{ fontWeight: '700' }}>{g.label.map((l) => t(l)).join(' / ')}</Body>
            <Body>{t(`glossary.${g.key}`)}</Body>
          </View>
        ))}
      </Card>
      <Body muted>
        {t('disclaimer.short')} {t('attribution.cities')}
      </Body>
    </Screen>
  );
}
