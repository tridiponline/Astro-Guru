import type { ColorValue } from 'react-native';
import { Tabs } from 'expo-router';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';

type IconName = SymbolViewProps['name'];

function TabIcon({ name, color, size }: { name: IconName; color: ColorValue; size: number }) {
  return <SymbolView name={name} tintColor={color} size={size} />;
}

function icon(name: IconName) {
  return function TabBarIcon({ color, size }: { color: ColorValue; size: number }) {
    return <TabIcon name={name} color={color} size={size} />;
  };
}

export default function TabLayout() {
  const t = useT();
  const c = useColors();
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: c.accent,
        tabBarInactiveTintColor: c.textMuted,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border },
        headerStyle: { backgroundColor: c.surface },
        headerTintColor: c.text,
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('nav.today'), tabBarIcon: icon({ ios: 'sun.max', android: 'today', web: 'today' }) }} />
      <Tabs.Screen name="calendar" options={{ title: t('nav.calendar'), tabBarIcon: icon({ ios: 'calendar', android: 'calendar_month', web: 'calendar_month' }) }} />
      <Tabs.Screen name="muhurat" options={{ title: t('nav.muhurat'), tabBarIcon: icon({ ios: 'clock', android: 'schedule', web: 'schedule' }) }} />
      <Tabs.Screen name="kundli" options={{ title: t('nav.kundli'), tabBarIcon: icon({ ios: 'square.grid.3x3', android: 'grid_view', web: 'grid_view' }) }} />
      <Tabs.Screen name="settings" options={{ title: t('nav.settings'), tabBarIcon: icon({ ios: 'gearshape', android: 'settings', web: 'settings' }) }} />
      {/* Five tabs fit a phone; About opens from Settings, the companion from Today and Kundli. */}
      <Tabs.Screen name="about" options={{ title: t('nav.about'), href: null }} />
      <Tabs.Screen name="companion" options={{ title: t('nav.companion'), href: null }} />
    </Tabs>
  );
}
