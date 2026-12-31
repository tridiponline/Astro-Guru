import type { ReactNode, Ref } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type PressableProps, type ScrollViewInstance, type TextProps } from 'react-native';
import type { Quality } from '@astro-guru/astrology-engine';
import { font, minTouchTarget, radius, space, useColors } from '@/lib/theme';
import { useT } from '@/lib/i18n';

/** Scrollable screen body. Pass the same scrollRef on every render: react-native-web attaches it only on mount. */
export function Screen({ children, scrollRef }: { children: ReactNode; scrollRef?: Ref<ScrollViewInstance> }) {
  const c = useColors();
  return (
    <ScrollView
      ref={scrollRef}
      style={{ backgroundColor: c.background }}
      contentContainerStyle={styles.screen}
      keyboardShouldPersistTaps="handled"
      // Keyboard users on web must be able to scroll screens with no focusable content.
      tabIndex={Platform.OS === 'web' ? 0 : undefined}
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children, title, night }: { children: ReactNode; title?: string; night?: boolean }) {
  const c = useColors();
  return (
    <View style={[styles.card, { backgroundColor: night ? c.night : c.surface, borderColor: c.border }]}>
      {title ? <Heading level={2} color={night ? c.onNight : undefined}>{title}</Heading> : null}
      {children}
    </View>
  );
}

export function Heading({ children, level = 1, color }: { children: ReactNode; level?: 1 | 2 | 3; color?: string }) {
  const c = useColors();
  const size = level === 1 ? font.size['2xl'] : level === 2 ? font.size.lg : font.size.md;
  return (
    <Text accessibilityRole="header" style={{ color: color ?? c.text, fontSize: size, fontWeight: '700', marginBottom: space[2] }}>
      {children}
    </Text>
  );
}

export function Body({ children, muted, style, ...rest }: TextProps & { muted?: boolean; children: ReactNode }) {
  const c = useColors();
  return (
    <Text {...rest} style={[{ color: muted ? c.textMuted : c.text, fontSize: font.size.md, lineHeight: font.size.md * 1.45 }, style]}>
      {children}
    </Text>
  );
}

/** Term / value row (the mobile equivalent of a <dt>/<dd> pair). */
export function Fact({ term, children, night }: { term: string; children: ReactNode; night?: boolean }) {
  const c = useColors();
  return (
    <View style={styles.fact}>
      <Text style={{ color: night ? c.onNight : c.textMuted, fontSize: font.size.sm, fontWeight: '600' }}>{term}</Text>
      {typeof children === 'string' ? <Text style={{ color: night ? c.onNight : c.text, fontSize: font.size.md }}>{children}</Text> : children}
    </View>
  );
}

export function Button({ label, onPress, variant = 'default', disabled, ...rest }: Omit<PressableProps, 'children'> & { label: string; variant?: 'default' | 'primary' | 'danger' }) {
  const c = useColors();
  const bg = variant === 'primary' ? c.accent : c.surface;
  const fg = variant === 'primary' ? c.onAccent : variant === 'danger' ? c.inauspicious : c.text;
  const border = variant === 'danger' ? c.inauspicious : variant === 'primary' ? c.accent : c.border;
  return (
    <Pressable
      accessibilityRole="button"
      aria-disabled={!!disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 }]}
      {...rest}
    >
      <Text style={{ color: fg, fontSize: font.size.md, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

const QUALITY_ICON: Record<Quality, string> = { auspicious: '✓', neutral: '•', inauspicious: '!' };

export function QualityBadge({ quality }: { quality: Quality }) {
  const c = useColors();
  const t = useT();
  const fg = { auspicious: c.auspicious, neutral: c.neutral, inauspicious: c.inauspicious }[quality];
  const bg = { auspicious: c.auspiciousSoft, neutral: c.neutralSoft, inauspicious: c.inauspiciousSoft }[quality];
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={{ color: fg, fontSize: font.size.sm, fontWeight: '600' }}>
        {QUALITY_ICON[quality]} {t(`quality.${quality}`)}
      </Text>
    </View>
  );
}

export function NowBadge() {
  const c = useColors();
  const t = useT();
  return (
    <View style={[styles.badge, { backgroundColor: c.accent }]}>
      <Text style={{ color: c.onAccent, fontSize: font.size.sm, fontWeight: '700' }}>{t('ui.now')}</Text>
    </View>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  const c = useColors();
  return (
    <View accessibilityRole="summary" style={[styles.notice, { backgroundColor: c.accentSoft, borderLeftColor: c.accent }]}>
      <Text style={{ color: c.onAccentSoft, fontSize: font.size.md }}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: space[4], gap: space[4], paddingBottom: space[12] },
  card: { borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: radius.lg, padding: space[4], gap: space[2] },
  fact: { paddingVertical: space[1], gap: 2 },
  button: {
    minHeight: minTouchTarget,
    paddingHorizontal: space[4],
    borderRadius: radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: { alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: space[2], paddingVertical: 2 },
  notice: { borderLeftWidth: 4, borderRadius: radius.sm, padding: space[3] },
});

/** Single-choice group with radio semantics for screen readers. */
export function Choice<V extends string>({ label, hint, value, options, onChange }: {
  label: string;
  hint?: string;
  value: V;
  options: readonly { value: V; label: string }[];
  onChange: (v: V) => void;
}) {
  const c = useColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space[1] }}>
      <Text style={{ color: c.text, fontWeight: '600', fontSize: font.size.md }}>{label}</Text>
      {hint ? <Text style={{ color: c.textMuted, fontSize: font.size.sm }}>{hint}</Text> : null}
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            aria-checked={selected}
            onPress={() => onChange(o.value)}
            style={choiceStyles.choice}
          >
            <View style={[choiceStyles.radio, { borderColor: selected ? c.accent : c.border }]}>
              {selected ? <View style={[choiceStyles.radioDot, { backgroundColor: c.accent }]} /> : null}
            </View>
            <Text style={{ color: c.text, fontSize: font.size.md, flex: 1 }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const choiceStyles = StyleSheet.create({
  choice: { minHeight: minTouchTarget, flexDirection: 'row', alignItems: 'center', gap: space[3] },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
});
