import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View, type TextInputProps } from 'react-native';
import { font, minTouchTarget, radius, space, useColors } from '@/lib/theme';

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** HH:MM text field that commits only valid times. */
export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const c = useColors();
  const [text, setText] = useState(value);
  // Follow outside changes (e.g. data import) without an effect.
  const [committed, setCommitted] = useState(value);
  if (value !== committed) {
    setCommitted(value);
    setText(value);
  }
  return (
    <View style={{ gap: space[1] }}>
      <Text style={{ color: c.text, fontWeight: '600' }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={text}
        onChangeText={(v) => {
          setText(v);
          if (TIME_RE.test(v)) onChange(v);
        }}
        placeholder="HH:MM"
        placeholderTextColor={c.textMuted}
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        style={[styles.input, { borderColor: TIME_RE.test(text) ? c.border : c.inauspicious, color: c.text, backgroundColor: c.surface }]}
      />
    </View>
  );
}

/** Labelled single-line text field; validation is left to the form. */
export function TextField({ label, hint, value, onChange, invalid, ...rest }: Omit<TextInputProps, 'value' | 'onChange' | 'onChangeText'> & {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
}) {
  const c = useColors();
  return (
    <View style={{ gap: space[1] }}>
      <Text style={{ color: c.text, fontWeight: '600' }}>{label}</Text>
      {hint ? <Text style={{ color: c.textMuted, fontSize: font.size.sm }}>{hint}</Text> : null}
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        aria-invalid={invalid || undefined}
        value={value}
        onChangeText={onChange}
        placeholderTextColor={c.textMuted}
        style={[styles.input, { borderColor: invalid ? c.inauspicious : c.border, color: c.text, backgroundColor: c.surface }]}
        {...rest}
      />
    </View>
  );
}

export function SwitchRow({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <View style={styles.switchRow}>
      <Text style={{ color: c.text, fontSize: font.size.md, fontWeight: '600', flex: 1 }}>{label}</Text>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: c.accent, false: c.border }}
        thumbColor={c.surface}
      />
    </View>
  );
}

/** A compact on/off option for long lists (weekdays, nakshatras), with checkbox semantics. */
export function ToggleChip({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="checkbox"
      aria-checked={value}
      onPress={() => onChange(!value)}
      style={[styles.chip, { borderColor: value ? c.accent : c.border, backgroundColor: value ? c.accentSoft : c.surface }]}
    >
      <Text style={{ color: value ? c.onAccentSoft : c.text, fontSize: font.size.sm, fontWeight: value ? '700' : '400' }}>
        {/* The name comes from the label text; the tick is a visual cue only (state is aria-checked). */}
        {value ? <Text aria-hidden>✓ </Text> : null}
        {label}
      </Text>
    </Pressable>
  );
}

export function ChipGroup({ label, children }: { label: string; children: ReactNode }) {
  const c = useColors();
  return (
    <View role="group" aria-label={label} style={{ gap: space[2] }}>
      <Text style={{ color: c.text, fontWeight: '600', fontSize: font.size.md }}>{label}</Text>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

/** Show/hide section with aria-expanded. */
export function Disclosure({ title, children, initiallyOpen = false, badge }: { title: string; children: ReactNode; initiallyOpen?: boolean; badge?: ReactNode }) {
  const [open, setOpen] = useState(initiallyOpen);
  const c = useColors();
  return (
    <View style={{ gap: space[3] }}>
      <Pressable accessibilityRole="button" aria-expanded={open} onPress={() => setOpen(!open)} style={styles.disclosure}>
        <Text style={{ color: c.link, fontSize: font.size.md, fontWeight: '600' }}>
          {/* The arrow is decorative; aria-expanded carries the state. */}
          <Text aria-hidden>{open ? '▾' : '▸'} </Text>
          {title}
        </Text>
        {badge}
      </Pressable>
      {open ? children : null}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: minTouchTarget, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: space[3], fontSize: font.size.md },
  switchRow: { minHeight: minTouchTarget, flexDirection: 'row', alignItems: 'center', gap: space[3] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  chip: { minHeight: minTouchTarget, justifyContent: 'center', paddingHorizontal: space[3], borderRadius: radius.pill, borderWidth: 1 },
  disclosure: { minHeight: minTouchTarget, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
});
