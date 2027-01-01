import { useMemo } from 'react';
import { useColorScheme, type TextStyle, type ViewStyle } from 'react-native';
import {
  colors,
  elevation,
  font,
  layout,
  minTouchTarget,
  motion,
  nativeTextStyle,
  radius,
  space,
  typeScale,
  type ColorScheme,
  type TypeRole,
} from '@astro-guru/design-tokens';
import { useAppStore } from './store';

export { font, layout, minTouchTarget, motion, nativeTextStyle, radius, space };
export type { ColorScheme, TypeRole };

/** Colors for the user's theme preference ("system" follows the device). */
export function useColors(): ColorScheme & { scheme: 'light' | 'dark' } {
  const pref = useAppStore((s) => s.preferences.theme);
  const device = useColorScheme();
  const scheme = pref === 'system' ? (device === 'dark' ? 'dark' : 'light') : pref;
  return { ...colors[scheme], scheme };
}

export function useLanguage(): 'en' | 'hi' {
  return useAppStore((s) => s.preferences.language);
}

/**
 * Text styles for every type role in the current language. The font family
 * encodes the weight: never add fontWeight to these styles.
 */
export function useType(): Record<TypeRole, TextStyle> {
  const language = useLanguage();
  return useMemo(
    () => Object.fromEntries((Object.keys(typeScale) as TypeRole[]).map((r) => [r, nativeTextStyle(r, language)])) as Record<TypeRole, TextStyle>,
    [language],
  );
}

/** Body text family for inputs (TextInput has no role of its own). */
export function useInputFont(): TextStyle {
  const language = useLanguage();
  return useMemo(() => ({ fontFamily: nativeTextStyle('body', language).fontFamily, fontSize: 16 }), [language]);
}

/** e1 (cards, light theme only) and e2 (raised surfaces) as React Native boxShadow styles. */
export function useElevation(): { 1: ViewStyle; 2: ViewStyle } {
  const { scheme } = useColors();
  return useMemo(() => {
    const e = elevation[scheme];
    return { 1: e[1] === 'none' ? {} : { boxShadow: e[1] }, 2: { boxShadow: e[2] } };
  }, [scheme]);
}
