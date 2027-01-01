import { useState, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Switch, TextInput, View, type TextInputProps } from 'react-native';
import { minTouchTarget, radius, space, useColors, useInputFont } from '@/lib/theme';
import { AppText } from './ui';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Label (and hint) above a control: label→hint 4, hint→control 8. */
function FieldLabel({ label, hint }: { label: string; hint?: string }) {
  return (
    <View style={{ gap: space[1] }}>
      <AppText variant="label">{label}</AppText>
      {hint ? (
        <AppText variant="bodySm" tone="muted">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

/** HH:MM text field that commits only valid times. */
export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const c = useColors();
  const inputFont = useInputFont();
  const [text, setText] = useState(value);
  // Follow outside changes (e.g. data import) without an effect.
  const [committed, setCommitted] = useState(value);
  if (value !== committed) {
    setCommitted(value);
    setText(value);
  }
  const valid = TIME_RE.test(text);
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label={label} />
      <TextInput
        accessibilityLabel={label}
        aria-invalid={!valid || undefined}
        value={text}
        onChangeText={(v) => {
          setText(v);
          if (TIME_RE.test(v)) onChange(v);
        }}
        placeholder="HH:MM"
        placeholderTextColor={c.textMuted}
        keyboardType="numbers-and-punctuation"
        keyboardAppearance={c.scheme}
        maxLength={5}
        style={[styles.input, inputFont, valid ? { borderColor: c.border } : [styles.invalid, { borderColor: c.inauspicious }], { color: c.text, backgroundColor: c.surface }]}
      />
    </View>
  );
}

/** Labelled single-line text field; validation is left to the form. */
export function TextField({
  label,
  hint,
  value,
  onChange,
  invalid,
  multiline,
  style,
  ...rest
}: Omit<TextInputProps, 'value' | 'onChange' | 'onChangeText'> & {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
}) {
  const c = useColors();
  const inputFont = useInputFont();
  return (
    <View style={{ gap: space[2] }}>
      <FieldLabel label={label} hint={hint} />
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        aria-invalid={invalid || undefined}
        value={value}
        onChangeText={onChange}
        placeholderTextColor={c.textMuted}
        keyboardAppearance={c.scheme}
        multiline={multiline}
        style={[
          styles.input,
          inputFont,
          multiline && styles.multiline,
          invalid ? [styles.invalid, { borderColor: c.inauspicious }] : { borderColor: c.border },
          { color: c.text, backgroundColor: c.surface },
          style,
        ]}
        {...rest}
      />
    </View>
  );
}

export function SwitchRow({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <View style={styles.switchRow}>
      <AppText variant="body" weight={500} style={{ flex: 1 }}>
        {label}
      </AppText>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: c.accent, false: c.border }}
        thumbColor={c.surface}
        // react-native-web only: the thumb of an "on" switch (otherwise the browser's default colour).
        {...(Platform.OS === 'web' ? ({ activeThumbColor: c.surface } as object) : {})}
      />
    </View>
  );
}

/** A compact on/off option (chip) with checkbox semantics; checked chips show a tick and the accent ring. */
export function ToggleChip({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={value}
      onPress={() => onChange(!value)}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.chip,
        value
          ? { borderColor: c.accent, backgroundColor: c.accentSoft }
          : { borderColor: c.border, backgroundColor: hovered ? c.surfaceSunken : c.surface },
      ]}
    >
      {/* The name comes from the label text; the tick is a visual cue only (state is aria-checked). */}
      {value ? (
        <AppText variant="badge" aria-hidden style={{ color: c.onAccentSoft }}>
          ✓
        </AppText>
      ) : null}
      <AppText variant="badge" weight={value ? 600 : 400} style={{ color: value ? c.onAccentSoft : c.text }}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function ChipGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View role="group" aria-label={label} style={{ gap: space[2] }}>
      <AppText variant="label">{label}</AppText>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14 },
  multiline: { minHeight: 96, paddingVertical: space[3], textAlignVertical: 'top' },
  invalid: { borderWidth: 2 },
  switchRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space[3] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: {
    minHeight: minTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
});
