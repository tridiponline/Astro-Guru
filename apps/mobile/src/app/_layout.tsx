import { useEffect } from 'react';
import { AppState } from 'react-native';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppStoreProvider, useAppStore } from '@/lib/store';
import { rescheduleReminders } from '@/lib/notifications';
import { useColors } from '@/lib/theme';

export { ErrorBoundary } from 'expo-router';

/** Keeps the OS reminder queue in step with rules and preferences. */
function ReminderSync() {
  const hydrated = useAppStore((s) => s.hydrated);
  const rules = useAppStore((s) => s.notificationRules);
  const prefs = useAppStore((s) => s.preferences);
  const schemaVersion = useAppStore((s) => s.schemaVersion);
  const profiles = useAppStore((s) => s.profiles);
  const activeProfileId = useAppStore((s) => s.activeProfileId);
  const savedMuhurats = useAppStore((s) => s.savedMuhurats);

  useEffect(() => {
    if (!hydrated) return;
    const data = { schemaVersion, profiles, activeProfileId, preferences: prefs, notificationRules: rules, savedMuhurats };
    void rescheduleReminders(data).catch(() => {});
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void rescheduleReminders(data).catch(() => {});
    });
    return () => sub.remove();
  }, [hydrated, rules, prefs, schemaVersion, profiles, activeProfileId, savedMuhurats]);
  return null;
}

function ThemedStack() {
  const c = useColors();
  const base = c.scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: { ...base.colors, primary: c.accent, background: c.background, card: c.surface, text: c.text, border: c.border },
  };
  return (
    <ThemeProvider value={theme}>
      <StatusBar style={c.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <AppStoreProvider>
      <ReminderSync />
      <ThemedStack />
    </AppStoreProvider>
  );
}
