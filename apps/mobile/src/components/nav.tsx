import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useT } from '@/lib/i18n';
import { minTouchTarget, radius, space, useColors } from '@/lib/theme';
import { Icon, SunMark, type IconName } from './icons';
import { AppText } from './ui';

/** Header brand: the sun mark and the app name (plain text; each screen has its own h1). */
export function BrandTitle() {
  const t = useT();
  return (
    <View style={styles.brand}>
      <SunMark size={20} />
      <AppText variant="section" style={styles.brandName}>
        {t('app.name')}
      </AppText>
    </View>
  );
}

/** The gear in every tab's header; it navigates, so it is a link. */
export function SettingsButton() {
  const t = useT();
  const c = useColors();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={t('nav.settings')}
      onPress={() => router.push('/settings')}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.gear, (pressed || hovered) && { backgroundColor: c.surfaceSunken }]}
    >
      <Icon name="settings" size={24} color={c.text} />
    </Pressable>
  );
}

/** Tab icon in a 56×32 pill: filled with accent when focused (shape and weight, not colour alone). */
export function TabIcon({ name, focused }: { name: IconName; focused: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.pill, focused && { backgroundColor: c.accent }]}>
      <Icon name={name} size={24} color={focused ? c.onAccent : c.textMuted} />
    </View>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  brandName: { fontSize: 18, lineHeight: 24 },
  gear: { width: minTouchTarget, height: minTouchTarget, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginRight: space[2] },
  pill: { width: 56, height: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
