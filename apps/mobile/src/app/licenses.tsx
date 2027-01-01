import { Fragment } from 'react';
import { View } from 'react-native';
import { AppText, Disclosure, Divider, Screen } from '@/components/ui';
import { THIRD_PARTY_NOTICES } from '@/generated/third-party-notices';
import { useT } from '@/lib/i18n';

/**
 * Open-source licences (audit LIC-1): every package in the app's JavaScript
 * bundle, fonts and images, from scripts/third-party-notices.mjs. Each entry
 * opens to the package's own licence and notice text.
 */
export default function LicensesScreen() {
  const t = useT();
  return (
    <Screen>
      {/* The stack header is this screen's title (as on Settings). */}
      <AppText variant="bodyLg" tone="muted">
        {t('about.licencesLede')}
      </AppText>
      <View>
        {THIRD_PARTY_NOTICES.map((n, i) => (
          <Fragment key={`${n.name}@${n.version}`}>
            {i > 0 ? <Divider /> : null}
            <Disclosure title={n.name} titleWeight={500} summary={`${n.version} · ${t('about.licenceLabel', { license: n.license })}`}>
              <AppText variant="bodySm" selectable>
                {n.text}
              </AppText>
            </Disclosure>
          </Fragment>
        ))}
      </View>
    </Screen>
  );
}
