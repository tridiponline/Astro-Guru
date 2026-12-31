import { useColorScheme } from 'react-native';
import { colors, font, minTouchTarget, radius, space, type ColorScheme } from '@astro-guru/design-tokens';
import { useAppStore } from './store';

export { font, minTouchTarget, radius, space };
export type { ColorScheme };

/** Colors for the user's theme preference ("system" follows the device). */
export function useColors(): ColorScheme & { scheme: 'light' | 'dark' } {
  const pref = useAppStore((s) => s.preferences.theme);
  const device = useColorScheme();
  const scheme = pref === 'system' ? (device === 'dark' ? 'dark' : 'light') : pref;
  return { ...colors[scheme], scheme };
}
