import { useEffect } from 'react';
import { AppState, Platform, StyleSheet } from 'react-native';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from 'expo-router';
import { HeaderBackButton } from 'expo-router/react-navigation';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { enableScreens } from 'react-native-screens';
import { StatusBar } from 'expo-status-bar';
// One import per face keeps the other weights out of the bundle.
import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces/600SemiBold';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { NotoSansDevanagari_400Regular } from '@expo-google-fonts/noto-sans-devanagari/400Regular';
import { NotoSansDevanagari_500Medium } from '@expo-google-fonts/noto-sans-devanagari/500Medium';
import { NotoSansDevanagari_600SemiBold } from '@expo-google-fonts/noto-sans-devanagari/600SemiBold';
import { NotoSansDevanagari_700Bold } from '@expo-google-fonts/noto-sans-devanagari/700Bold';
import { useT } from '@/lib/i18n';
import { AppStoreProvider, useAppStore } from '@/lib/store';
import { rescheduleReminders } from '@/lib/notifications';
import { nativeTextStyle, useColors, useLanguage } from '@/lib/theme';

export { ErrorBoundary } from 'expo-router';

/** A deep link to Settings or About still has the tabs underneath, so Back works. */
export const unstable_settings = { initialRouteName: '(tabs)' };

// react-native-web: hide inactive tabs (display: none), so only the focused tab is in the
// accessibility tree and the keyboard order. Native platforms already do this.
if (Platform.OS === 'web') enableScreens(true);

// Keep the splash screen up until the bundled fonts are ready (no flash of system fonts).
void SplashScreen.preventAutoHideAsync();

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
  const t = useT();
  const router = useRouter();
  const language = useLanguage();
  const base = c.scheme === 'dark' ? DarkTheme : DefaultTheme;
  // Navigation chrome (back labels) uses the bundled faces too; the family carries the weight.
  const face = (w: 400 | 500 | 600 | 700) => ({ fontFamily: nativeTextStyle('body', language, w).fontFamily, fontWeight: '400' as const });
  const theme = {
    ...base,
    colors: { ...base.colors, primary: c.accent, background: c.background, card: c.background, text: c.text, border: c.divider },
    fonts: { regular: face(400), medium: face(500), bold: face(600), heavy: face(700) },
  };
  return (
    <ThemeProvider value={theme}>
      <StatusBar style={c.scheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: c.background },
          headerTintColor: c.text,
          headerTitleStyle: { fontFamily: nativeTextStyle('subsection', language).fontFamily, fontSize: 18 },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: c.background },
          headerBackTitle: t('common.back'),
          // The web back button's name would otherwise be the route name plus an English "back".
          // Its default box is 30×30; navigation targets are at least 44×44 (spec §2.6).
          headerLeft:
            Platform.OS === 'web'
              ? (props) =>
                  props.canGoBack ? (
                    <HeaderBackButton {...props} accessibilityLabel={t('common.back')} onPress={() => router.back()} style={styles.back} />
                  ) : null
              : undefined,
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="settings" options={{ title: t('nav.settings') }} />
        <Stack.Screen name="about" options={{ title: t('nav.about') }} />
        <Stack.Screen name="licenses" options={{ title: t('about.licencesLink') }} />
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Fraunces_600SemiBold,
    NotoSansDevanagari_400Regular,
    NotoSansDevanagari_500Medium,
    NotoSansDevanagari_600SemiBold,
    NotoSansDevanagari_700Bold,
  });

  useEffect(() => {
    if (loaded || error) void SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <AppStoreProvider>
      <ReminderSync />
      <ThemedStack />
    </AppStoreProvider>
  );
}

const styles = StyleSheet.create({
  // Same icon position as the default (11px from the edge), in a 44×44 box.
  back: { minWidth: 44, minHeight: 44, marginHorizontal: 4, marginVertical: 0, justifyContent: 'center' },
});
