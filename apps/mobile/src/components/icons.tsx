import { View, type ColorValue } from 'react-native';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import Svg, { Circle, Path } from 'react-native-svg';
import { useColors } from '@/lib/theme';

/** The same icon names as the web (lucide) set; SF Symbols on iOS, Material Symbols on Android and web. */
const ICONS = {
  today: { ios: 'sun.max', android: 'today', web: 'today' },
  calendar: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' },
  muhurat: { ios: 'clock', android: 'schedule', web: 'schedule' },
  kundli: { ios: 'square.grid.3x3', android: 'grid_view', web: 'grid_view' },
  companion: { ios: 'bubble.left.and.bubble.right', android: 'forum', web: 'forum' },
  settings: { ios: 'gearshape', android: 'settings', web: 'settings' },
  about: { ios: 'info.circle', android: 'info', web: 'info' },
  sunrise: { ios: 'sunrise', android: 'wb_twilight', web: 'wb_twilight' },
  sunset: { ios: 'sunset', android: 'wb_twilight', web: 'wb_twilight' },
  moonrise: { ios: 'moonrise', android: 'nightlight', web: 'nightlight' },
  moonset: { ios: 'moonset', android: 'bedtime', web: 'bedtime' },
  chevronDown: { ios: 'chevron.down', android: 'expand_more', web: 'expand_more' },
  chevronLeft: { ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' },
  chevronRight: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  place: { ios: 'mappin', android: 'location_on', web: 'location_on' },
  privacy: { ios: 'lock', android: 'lock', web: 'lock' },
  edit: { ios: 'pencil', android: 'edit', web: 'edit' },
  add: { ios: 'plus', android: 'add', web: 'add' },
  delete: { ios: 'trash', android: 'delete', web: 'delete' },
  share: { ios: 'square.and.arrow.up', android: 'share', web: 'share' },
  report: { ios: 'flag', android: 'flag', web: 'flag' },
  check: { ios: 'checkmark', android: 'check', web: 'check' },
  info: { ios: 'info.circle', android: 'info', web: 'info' },
} as const satisfies Record<string, SymbolViewProps['name']>;

export type IconName = keyof typeof ICONS;

/** A decorative icon: always hidden from screen readers (the control around it carries the name). */
export function Icon({ name, size = 20, color }: { name: IconName; size?: number; color?: ColorValue }) {
  const c = useColors();
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      <SymbolView name={ICONS[name]} size={size} tintColor={color ?? c.textMuted} />
    </View>
  );
}

/** The Astro Guru sun mark: a disc inside a ring, in accent. Decorative. */
export function SunMark({ size = 24 }: { size?: number }) {
  const c = useColors();
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 16 16">
        <Circle cx={8} cy={8} r={3} fill={c.accent} />
        <Circle cx={8} cy={8} r={6.5} fill="none" stroke={c.accent} strokeWidth={1.5} />
      </Svg>
    </View>
  );
}

export type MoonKind = 'purnima' | 'amavasya' | 'ekadashi';

/** Observance glyph: ring (Purnima), disc (Amavasya), half-filled ring (Ekadashi). Decorative; the text names the day. */
export function MoonGlyph({ kind, size = 10 }: { kind: MoonKind; size?: number }) {
  const c = useColors();
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 10 10">
        {kind === 'amavasya' ? (
          <Circle cx={5} cy={5} r={5} fill={c.accent} />
        ) : (
          <>
            {kind === 'ekadashi' ? <Path d="M5 1 A4 4 0 0 0 5 9 Z" fill={c.accent} /> : null}
            <Circle cx={5} cy={5} r={4} fill="none" stroke={c.accent} strokeWidth={2} />
          </>
        )}
      </Svg>
    </View>
  );
}
