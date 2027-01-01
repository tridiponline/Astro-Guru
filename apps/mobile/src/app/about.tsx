import { Fragment, type ReactNode } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ENGINE_EPHEMERIS, formatDms, trueAyanamsa } from '@astro-guru/astrology-engine';
import { Icon } from '@/components/icons';
import { AppText, Divider, headingProps, ListRow, Notice, PageHeader, Screen } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { useAppStore } from '@/lib/store';
import { space, useColors } from '@/lib/theme';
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

/** A reading section: divider above, an h2 and its prose (no cards on this page). */
function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.part}>
      <Divider />
      <AppText variant="section" {...headingProps(2)}>
        {title}
      </AppText>
      {children}
    </View>
  );
}

function Prose({ children }: { children: string }) {
  return <AppText variant="bodyLg">{children}</AppText>;
}

function Item({ children, check }: { children: string; check?: boolean }) {
  const c = useColors();
  return (
    <View style={styles.item}>
      {check ? (
        <View style={[styles.marker, styles.iconMarker]}>
          <Icon name="check" size={20} color={c.auspicious} />
        </View>
      ) : (
        <AppText variant="bodyLg" tone="muted" aria-hidden style={styles.marker}>
          •
        </AppText>
      )}
      <AppText variant="bodyLg" style={{ flex: 1 }}>
        {children}
      </AppText>
    </View>
  );
}

export default function AboutScreen() {
  const t = useT();
  const riseSet = useAppStore((s) => s.preferences.riseSet);
  const nowMs = useNow();
  const router = useRouter();
  return (
    <Screen>
      <PageHeader title={t('ui.aboutTitle')} lede={t('ui.aboutLede')} />
      <View style={styles.page}>
        <Part title={t('about.methodHeading')}>
          <Item>{t('method.ayanamsa', { system: 'Lahiri', value: formatDms(trueAyanamsa(nowMs)) })}</Item>
          <Item>{t(riseSet === 'upper-limb-refracted' ? 'method.sunrise' : 'method.sunriseCenter')}</Item>
          <Item>{t('method.day')}</Item>
          <Item>{t('method.ephemeris', { name: ENGINE_EPHEMERIS })}</Item>
        </Part>
        <Part title={t('about.accuracyHeading')}>
          <Item check>{t('about.accuracySun')}</Item>
          <Item check>{t('about.accuracyLimbs')}</Item>
          <Item check>{t('about.accuracyPlanets')}</Item>
          <AppText variant="body" tone="muted">
            {t('about.accuracyTests')}
          </AppText>
        </Part>
        <Part title={t('about.traditionHeading')}>
          <Prose>{t('about.traditionText')}</Prose>
          <Prose>{t('disclaimer.observance')}</Prose>
          <Notice>
            <AppText variant="subsection" {...headingProps(3)}>
              {t('about.notShownHeading')}
            </AppText>
            <AppText variant="body">{t('about.notShownText')}</AppText>
          </Notice>
        </Part>
        <Part title={t('about.privacyHeading')}>
          <Prose>{t('about.privacyText')}</Prose>
        </Part>
        <Part title={t('about.glossaryHeading')}>
          {GLOSSARY.map((g, i) => (
            <Fragment key={g.key}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.term}>
                <AppText variant="subsection">{g.label.map((l) => t(l)).join(' / ')}</AppText>
                <AppText variant="body">{t(`glossary.${g.key}`)}</AppText>
              </View>
            </Fragment>
          ))}
        </Part>
        <Part title={t('about.creditsHeading')}>
          <Prose>{t('about.creditsText')}</Prose>
          <ListRow icon="info" title={t('about.licencesLink')} onPress={() => router.push('/licenses')} />
          <Prose>{t('about.citiesCredit')}</Prose>
          <ListRow title={t('about.geonamesLink')} onPress={() => void Linking.openURL('https://www.geonames.org')} />
          <ListRow title={t('about.ccByLink')} onPress={() => void Linking.openURL('https://creativecommons.org/licenses/by/4.0/')} />
        </Part>
        <AppText variant="bodySm" tone="muted">
          {`${t('disclaimer.short')} ${t('attribution.cities')}`}
        </AppText>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // 40 between sections (the Screen gap is 24, the divider sits at the top of each part).
  page: { gap: space[10] },
  part: { gap: space[4] },
  item: { flexDirection: 'row', gap: space[3], alignItems: 'flex-start' },
  marker: { width: 20, textAlign: 'center' },
  // Centres a 20px icon on the first 28px line of bodyLg.
  iconMarker: { alignItems: 'center', paddingTop: 4 },
  term: { gap: space[1] },
});
