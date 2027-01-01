import { StyleSheet } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';
import { PlatformPressable } from 'expo-router/react-navigation';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { IconName } from '@/components/icons';
import { BrandTitle, SettingsButton, TabIcon } from '@/components/nav';
import { AppText } from '@/components/ui';
import { useT } from '@/lib/i18n';
import { layout, useColors } from '@/lib/theme';

const TABS: readonly { name: string; icon: IconName }[] = [
  { name: 'index', icon: 'today' },
  { name: 'calendar', icon: 'calendar' },
  { name: 'muhurat', icon: 'muhurat' },
  { name: 'kundli', icon: 'kundli' },
  { name: 'companion', icon: 'companion' },
];
const TITLE_KEYS: Record<string, string> = { index: 'nav.today', calendar: 'nav.calendar', muhurat: 'nav.muhurat', kundli: 'nav.kundli', companion: 'nav.companion' };

/**
 * Five tabs: Today, Calendar, Muhurat, Kundli, Companion. Settings is the gear
 * in every header and About opens from Settings (both stack screens). Back
 * follows history, so Android back from the Companion returns to the tab it
 * was opened from.
 */
const styles = StyleSheet.create({
  tabButton: { paddingVertical: 0, paddingHorizontal: 2, justifyContent: 'center' },
  // Like the web bar's minmax(max-content, 1fr): each tab is at least as wide as its
  // pill or label, and the rest is shared. At 320 "Companion" (67px) gets its width
  // instead of an equal 64px column that cut it to "Compan…".
  tabItem: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto' },
});

export default function TabLayout() {
  const t = useT();
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      backBehavior="history"
      screenOptions={{
        sceneStyle: { backgroundColor: c.background },
        headerTitle: () => <BrandTitle />,
        headerTitleAlign: 'left',
        headerRight: () => <SettingsButton />,
        headerStyle: { backgroundColor: c.background, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.divider },
        headerShadowVisible: false,
        tabBarStyle: {
          backgroundColor: c.surface,
          borderTopColor: c.divider,
          borderTopWidth: StyleSheet.hairlineWidth,
          height: layout.tabBar + insets.bottom,
          paddingTop: 6,
          paddingBottom: 6 + insets.bottom,
        },
        tabBarIconStyle: { width: 56, height: 32 },
        tabBarItemStyle: styles.tabItem,
        // Phone layout at every width (spec §1.1): React Navigation would put the labels beside
        // the icons at 768 and wider and in landscape, where the pill then touches its label.
        tabBarLabelPosition: 'below-icon',
        // The default button pads 5px on every side, which left the label 9px of the 55px row and
        // clipped its descenders (MOBILE-11). Icon 32 + 2 + label line (16, Hindi 20) fit centred.
        tabBarButton: ({ style, ...props }) => <PlatformPressable {...props} style={[style, styles.tabButton]} />,
        tabBarLabel: ({ focused, children }) => (
          <AppText
            variant="caption"
            weight={focused ? 600 : 500}
            numberOfLines={1}
            // Only under large text on the narrowest phones, where even content-wide tabs
            // cannot fit all five labels (iOS honours the minimum; Android shrinks as needed).
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            maxFontSizeMultiplier={1.3}
            style={{ color: focused ? c.text : c.textMuted, marginTop: 2 }}
          >
            {children}
          </AppText>
        ),
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{ title: t(TITLE_KEYS[tab.name]!), tabBarIcon: ({ focused }) => <TabIcon name={tab.icon} focused={focused} /> }}
        />
      ))}
    </Tabs>
  );
}
