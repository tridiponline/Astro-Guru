import { Children, Fragment, isValidElement, useState, type ReactNode, type Ref } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type PressableProps,
  type ScrollViewInstance,
  type StyleProp,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import type { Quality } from '@astro-guru/astrology-engine';
import { useRangeText, useT } from '@/lib/i18n';
import { layout, minTouchTarget, nativeTextStyle, radius, space, useColors, useElevation, useLanguage, type ColorScheme, type TypeRole } from '@/lib/theme';
import { Icon, type IconName } from './icons';

// --- Text ----------------------------------------------------------------------

export type Tone = 'default' | 'muted' | 'onNight' | 'onNightMuted' | 'link' | 'error' | 'onAccentSoft';

function toneColor(c: ColorScheme, tone: Tone): string {
  return {
    default: c.text,
    muted: c.textMuted,
    onNight: c.onNight,
    onNightMuted: c.onNightMuted,
    link: c.link,
    error: c.inauspicious,
    onAccentSoft: c.onAccentSoft,
  }[tone];
}

/**
 * The only way screens style text: a type role in the current language
 * (Inter / Fraunces in English, Noto Sans Devanagari in Hindi). The family
 * encodes the weight, so never pass fontWeight in `style`. `lang` forces a
 * family for text in the other script (e.g. "हिन्दी" in the English UI).
 */
export function AppText({
  variant = 'body',
  tone = 'default',
  weight,
  lang,
  style,
  ...rest
}: TextProps & { variant?: TypeRole; tone?: Tone; weight?: 400 | 500 | 600 | 700; lang?: 'en' | 'hi' }) {
  const c = useColors();
  const language = useLanguage();
  return <Text {...rest} style={[nativeTextStyle(variant, lang ?? language, weight), { color: toneColor(c, tone) }, style]} />;
}

/** Props for a heading of a given level (react-native-web renders h1–h6; native exposes a header). */
export function headingProps(level: 1 | 2 | 3 | 4) {
  return { role: 'heading' as const, ...({ 'aria-level': level } as object) };
}

/** Hidden from view, still read by screen readers. */
export const visuallyHidden: ViewStyle = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 };

// --- Layout --------------------------------------------------------------------

/** Scrollable screen body. Pass the same scrollRef on every render: react-native-web attaches it only on mount. */
export function Screen({ children, scrollRef }: { children: ReactNode; scrollRef?: Ref<ScrollViewInstance> }) {
  const c = useColors();
  const { width } = useWindowDimensions();
  // Tablets keep the phone layout, centred at a readable width.
  const wide = width >= 700;
  return (
    <ScrollView
      ref={scrollRef}
      style={{ backgroundColor: c.background }}
      contentContainerStyle={[styles.screen, wide && { width: '100%', maxWidth: layout.nativeMaxContent, alignSelf: 'center', paddingHorizontal: layout.gutter.tablet }]}
      keyboardShouldPersistTaps="handled"
      // Keyboard users on web must be able to scroll screens with no focusable content.
      tabIndex={Platform.OS === 'web' ? 0 : undefined}
    >
      {children}
    </ScrollView>
  );
}

/** Page title block: optional eyebrow (place), the h1, a lede and actions below. */
export function PageHeader({
  title,
  variant = 'title',
  eyebrow,
  lede,
  actions,
}: {
  title: string;
  variant?: 'title' | 'display';
  eyebrow?: ReactNode;
  lede?: string;
  actions?: ReactNode;
}) {
  return (
    <View style={{ gap: space[2] }}>
      {eyebrow ? <View style={styles.eyebrow}>{eyebrow}</View> : null}
      <AppText variant={variant} {...headingProps(1)}>
        {title}
      </AppText>
      {lede ? (
        <AppText variant="bodyLg" tone="muted">
          {lede}
        </AppText>
      ) : null}
      {actions ? <View style={{ marginTop: space[2] }}>{actions}</View> : null}
    </View>
  );
}

/** A page section: the heading sits on the page background, the content below it (usually in a Card). */
export function Section({ title, description, actions, children }: { title: string; description?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={{ gap: space[1] }}>
        <View style={styles.sectionHead}>
          <AppText variant="section" {...headingProps(2)} style={{ flexShrink: 1 }}>
            {title}
          </AppText>
          {actions}
        </View>
        {description ? (
          <AppText variant="bodySm" tone="muted">
            {description}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

export function Card({
  children,
  variant = 'default',
  padding = 'md',
  style,
}: {
  children: ReactNode;
  variant?: 'default' | 'quiet' | 'raised';
  padding?: 'md' | 'flush';
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const e = useElevation();
  const look: ViewStyle =
    variant === 'quiet'
      ? { backgroundColor: c.surfaceSunken }
      : variant === 'raised'
        ? { backgroundColor: c.surfaceRaised, ...e[2] }
        : { backgroundColor: c.surface, borderWidth: 1, borderColor: c.divider, ...e[1] };
  return <View style={[styles.card, look, padding === 'flush' ? styles.flush : styles.padded, style]}>{children}</View>;
}

/** Decorative hairline between rows or groups. */
export function Divider({ inset = 0 }: { inset?: number }) {
  const c = useColors();
  return <View style={{ height: 1, backgroundColor: c.divider, marginHorizontal: inset }} />;
}

/** Children separated by dividers (the rows of a flush card). */
export function Rows({ children }: { children: ReactNode }) {
  const items = Children.toArray(children).filter(isValidElement);
  return (
    <>
      {items.map((child, i) => (
        <Fragment key={child.key ?? i}>
          {i > 0 ? <Divider /> : null}
          {child}
        </Fragment>
      ))}
    </>
  );
}

// --- Buttons -------------------------------------------------------------------

export type ButtonVariant = 'secondary' | 'primary' | 'tertiary' | 'danger';

export function Button({
  label,
  onPress,
  variant = 'secondary',
  icon,
  busy,
  disabled,
  align = 'center',
  style,
  ...rest
}: Omit<PressableProps, 'children' | 'style'> & {
  label: string;
  variant?: ButtonVariant;
  icon?: IconName;
  busy?: boolean;
  /** `start` for list-like buttons (companion suggestions) whose wrapped lines should not be centred. */
  align?: 'center' | 'start';
  style?: StyleProp<ViewStyle>;
}) {
  const c = useColors();
  const off = !!disabled || !!busy;
  const fg = off ? c.textMuted : variant === 'primary' ? c.onAccent : variant === 'danger' ? c.inauspicious : variant === 'tertiary' ? c.link : c.text;
  return (
    <Pressable
      accessibilityRole="button"
      aria-disabled={off}
      disabled={off}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        styles.button,
        align === 'start' && { justifyContent: 'flex-start' },
        variant === 'tertiary' && styles.tertiary,
        off
          ? // Disabled controls are never faded: the surface, border and muted text say it.
            { backgroundColor: c.surface, borderColor: c.border }
          : variant === 'primary'
            ? { backgroundColor: c.accent, borderColor: c.accent, opacity: pressed ? 0.88 : 1 }
            : variant === 'danger'
              ? { backgroundColor: pressed || hovered ? c.surfaceSunken : 'transparent', borderColor: c.inauspicious }
              : variant === 'tertiary'
                ? { backgroundColor: 'transparent', borderColor: 'transparent' }
                : { backgroundColor: pressed ? c.divider : hovered ? c.surfaceSunken : c.surface, borderColor: c.border },
        style,
      ]}
      {...rest}
    >
      {({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => (
        <>
          {icon ? <Icon name={icon} size={20} color={fg} /> : null}
          <AppText
            variant="body"
            weight={variant === 'primary' ? 600 : 500}
            style={[{ color: fg, textAlign: align === 'start' ? 'auto' : 'center', flexShrink: 1 }, variant === 'tertiary' && (pressed || hovered) && { textDecorationLine: 'underline' }]}
          >
            {label}
          </AppText>
        </>
      )}
    </Pressable>
  );
}

/** 44×44 icon-only button; `label` is its accessible name. */
export function IconButton({ icon, label, onPress, accessibilityRole = 'button' }: { icon: IconName; label: string; onPress: () => void; accessibilityRole?: 'button' | 'link' }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole={accessibilityRole}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.iconButton, (pressed || hovered) && { backgroundColor: c.surfaceSunken }]}
    >
      <Icon name={icon} size={20} color={c.text} />
    </Pressable>
  );
}

// --- Badges --------------------------------------------------------------------

const QUALITY_GLYPH: Record<Quality, string> = { auspicious: '✓', neutral: '•', inauspicious: '−' };

export function Badge({ children, bg, fg, glyph }: { children: string; bg: string; fg: string; glyph?: ReactNode }) {
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      {glyph}
      <AppText variant="badge" style={{ color: fg }}>
        {children}
      </AppText>
    </View>
  );
}

/** Traditional quality: soft background, strong text, a glyph and words (never colour alone). */
export function QualityBadge({ quality }: { quality: Quality }) {
  const c = useColors();
  const t = useT();
  const fg = { auspicious: c.auspicious, neutral: c.neutral, inauspicious: c.inauspicious }[quality];
  const bg = { auspicious: c.auspiciousSoft, neutral: c.neutralSoft, inauspicious: c.inauspiciousSoft }[quality];
  return (
    <Badge bg={bg} fg={fg} glyph={<AppText variant="badge" aria-hidden style={{ color: fg }}>{QUALITY_GLYPH[quality]}</AppText>}>
      {t(`quality.${quality}`)}
    </Badge>
  );
}

export function NowBadge({ label }: { label?: string }) {
  const c = useColors();
  const t = useT();
  return (
    <Badge bg={c.accent} fg={c.onAccent} glyph={<View aria-hidden style={[styles.nowDot, { backgroundColor: c.onAccent }]} />}>
      {label ?? t('ui.now')}
    </Badge>
  );
}

export function ScoreBadge({ score }: { score: number }) {
  const c = useColors();
  const t = useT();
  const good = score > 0;
  return (
    <Badge bg={good ? c.auspiciousSoft : c.neutralSoft} fg={good ? c.auspicious : c.neutral}>
      {t('muhurat.score', { score })}
    </Badge>
  );
}

export function PlainBadge({ children }: { children: string }) {
  const c = useColors();
  return (
    <Badge bg={c.surfaceSunken} fg={c.text}>
      {children}
    </Badge>
  );
}

// --- Times -----------------------------------------------------------------------

/** A clock-time range that never breaks inside a time (only around the dash). */
export function TimeRange({
  start,
  end,
  referenceDate,
  timeZone,
  variant = 'data',
  tone = 'default',
  style,
}: {
  start: string;
  end: string;
  referenceDate: string;
  timeZone: string;
  variant?: TypeRole;
  tone?: Tone;
  style?: TextProps['style'];
}) {
  const text = useRangeText(timeZone, referenceDate);
  return (
    <AppText variant={variant} tone={tone} style={style}>
      {text(start, end)}
    </AppText>
  );
}

// --- Choices ---------------------------------------------------------------------

export interface Option<V extends string> {
  value: V;
  label: string;
  description?: string;
}

/** Label and optional hint above a control (label→hint 4). */
function FieldHead({ label, hint }: { label: string; hint?: string }) {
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

/** Radio semantics with a segmented look: a sunken track, the selected option ringed in accent. */
export function SegmentedControl<V extends string>({
  legend,
  hideLegend,
  hint,
  value,
  options,
  onChange,
  optionLang,
  compact,
}: {
  legend: string;
  hideLegend?: boolean;
  hint?: string;
  value: V;
  options: readonly Option<V>[];
  onChange: (v: V) => void;
  /** Script of each option label when it differs from the UI language (language names). */
  optionLang?: (v: V) => 'en' | 'hi' | undefined;
  /** Short labels (numbers): narrower segments so more fit on a row. */
  compact?: boolean;
}) {
  const c = useColors();
  return (
    <View style={{ gap: space[2] }}>
      {hideLegend ? null : <FieldHead label={legend} hint={hint} />}
      <View accessibilityRole="radiogroup" accessibilityLabel={legend} style={[styles.track, { backgroundColor: c.surfaceSunken }]}>
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={o.value}
              accessibilityRole="radio"
              aria-checked={selected}
              onPress={() => onChange(o.value)}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [
                styles.segment,
                compact && styles.segmentCompact,
                selected
                  ? { backgroundColor: c.accentSoft, borderColor: c.accent }
                  : { backgroundColor: hovered ? c.surface : 'transparent', borderColor: 'transparent' },
              ]}
            >
              <AppText variant="body" weight={selected ? 600 : 400} lang={optionLang?.(o.value)} style={{ color: selected ? c.onAccentSoft : c.text, textAlign: 'center' }}>
                {o.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * Tabs with the segmented look (Day / Night), each with its own panel.
 * `initial` is read on mount only: key the component by whatever should
 * reset it (the date). With a single tab there is nothing to switch, so the
 * tab's name is shown as a heading above its panel instead.
 */
export function SegmentedTabs<V extends string>({
  label,
  initial,
  tabs,
}: {
  label: string;
  initial: V;
  tabs: readonly { value: V; label: string; caption?: ReactNode; panel: ReactNode }[];
}) {
  const c = useColors();
  const [value, setValue] = useState<V>(initial);
  const current = tabs.find((x) => x.value === value) ?? tabs[0]!;
  if (tabs.length === 1) {
    return (
      <View style={{ gap: space[3] }}>
        <AppText variant="eyebrow" tone="muted" {...headingProps(3)}>
          {current.label}
        </AppText>
        {current.caption ? <View>{current.caption}</View> : null}
        {current.panel}
      </View>
    );
  }
  return (
    <View style={{ gap: space[3] }}>
      <View accessibilityRole="tablist" accessibilityLabel={label} style={[styles.track, { backgroundColor: c.surfaceSunken }]}>
        {tabs.map((tab) => {
          const selected = tab.value === current.value;
          return (
            <Pressable
              key={tab.value}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              aria-selected={selected}
              onPress={() => setValue(tab.value)}
              style={[styles.segment, selected ? { backgroundColor: c.accentSoft, borderColor: c.accent } : { borderColor: 'transparent' }]}
            >
              <AppText variant="body" weight={selected ? 600 : 400} style={{ color: selected ? c.onAccentSoft : c.text }}>
                {tab.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
      {current.caption ? <View>{current.caption}</View> : null}
      <View role="tabpanel" accessibilityLabel={current.label}>
        {current.panel}
      </View>
    </View>
  );
}

/** Single-choice list with visible radio circles and optional descriptions. */
export function Choice<V extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: V;
  options: readonly Option<V>[];
  onChange: (v: V) => void;
}) {
  const c = useColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ gap: space[1] }}>
      <FieldHead label={label} hint={hint} />
      {options.map((o) => {
        const selected = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="radio" aria-checked={selected} onPress={() => onChange(o.value)} style={styles.choice}>
            <View style={[styles.radio, { borderColor: selected ? c.accent : c.border }]}>
              {selected ? <View style={[styles.radioDot, { backgroundColor: c.accent }]} /> : null}
            </View>
            <View style={{ flex: 1 }}>
              <AppText variant="body" weight={selected ? 600 : 400}>
                {o.label}
              </AppText>
              {o.description ? (
                <AppText variant="bodySm" tone="muted">
                  {o.description}
                </AppText>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

// --- Feedback ------------------------------------------------------------------

/** info (quiet note), attention (accent bar: polar days, skipped days, blocked notifications) or error. */
export function Notice({
  tone = 'info',
  title,
  icon,
  action,
  children,
}: {
  tone?: 'info' | 'attention' | 'error';
  title?: string;
  icon?: IconName;
  action?: ReactNode;
  children?: ReactNode;
}) {
  const c = useColors();
  const look: ViewStyle =
    tone === 'attention'
      ? { backgroundColor: c.accentSoft, borderLeftWidth: 3, borderLeftColor: c.accent }
      : tone === 'error'
        ? { backgroundColor: c.inauspiciousSoft }
        : { backgroundColor: c.surfaceSunken };
  const bodyTone: Tone = tone === 'attention' ? 'onAccentSoft' : 'default';
  return (
    <View role={tone === 'error' ? 'alert' : tone === 'info' ? 'note' : undefined} style={[styles.notice, look]}>
      {tone === 'info' ? <Icon name={icon ?? 'info'} size={20} color={c.textMuted} /> : icon ? <Icon name={icon} size={20} color={toneColor(c, bodyTone)} /> : null}
      <View style={{ flex: 1, gap: space[1] }}>
        {title ? (
          <AppText variant="body" weight={600} style={{ color: tone === 'error' ? c.inauspicious : toneColor(c, bodyTone) }}>
            {title}
          </AppText>
        ) : null}
        {typeof children === 'string' ? (
          <AppText variant="body" tone={bodyTone}>
            {children}
          </AppText>
        ) : (
          children
        )}
        {action}
      </View>
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body: string; action?: ReactNode }) {
  const c = useColors();
  return (
    <Card variant="quiet" style={styles.empty}>
      <View style={[styles.emptyIcon, { backgroundColor: c.surface }]}>
        <Icon name={icon} size={28} color={c.textMuted} />
      </View>
      <AppText variant="subsection" style={{ textAlign: 'center' }}>
        {title}
      </AppText>
      <AppText variant="body" tone="muted" style={{ textAlign: 'center', maxWidth: 360 }}>
        {body}
      </AppText>
      {action}
    </Card>
  );
}

/** Static placeholder blocks while data loads; announced once as "Loading…". */
export function Skeleton({ blocks }: { blocks: readonly { height: number; width?: ViewStyle['width']; night?: boolean; radius?: number }[] }) {
  const c = useColors();
  const t = useT();
  return (
    <View role="status" aria-busy accessibilityLabel={t('common.loading')} style={{ gap: space[4] }}>
      {blocks.map((b, i) => (
        <View
          key={i}
          style={{ height: b.height, width: b.width ?? '100%', borderRadius: b.radius ?? radius.sm, backgroundColor: b.night ? c.nightDeep : c.surfaceSunken }}
        />
      ))}
    </View>
  );
}

/** Screen-shaped loading state: a title bar and two blocks. */
export function ScreenSkeleton({ variant = 'page' }: { variant?: 'today' | 'calendar' | 'page' }) {
  const blocks =
    variant === 'today'
      ? [
          { height: 20, width: '40%' as const },
          { height: 34, width: '70%' as const },
          { height: 24, width: '50%' as const },
          { height: 180, radius: radius.lg },
          { height: 240, night: true, radius: radius.lg },
        ]
      : variant === 'calendar'
        ? [{ height: 34, width: '60%' as const }, { height: 24, width: '45%' as const }, { height: 360, radius: radius.lg }]
        : [{ height: 34, width: '60%' as const }, { height: 160, radius: radius.lg }, { height: 160, radius: radius.lg }];
  return <Skeleton blocks={blocks} />;
}

// --- Lists -----------------------------------------------------------------------

/** A navigation row: icon, title, description and a chevron. */
export function ListRow({
  title,
  description,
  icon,
  leading,
  onPress,
  trailing,
}: {
  title: string;
  description?: string;
  icon?: IconName;
  leading?: ReactNode;
  onPress: () => void;
  trailing?: ReactNode;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.listRow, (pressed || hovered) && { backgroundColor: c.surfaceSunken }]}
    >
      {leading ?? (icon ? <Icon name={icon} size={20} color={c.textMuted} /> : null)}
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="body" weight={600}>
          {title}
        </AppText>
        {description ? (
          <AppText variant="bodySm" tone="muted">
            {description}
          </AppText>
        ) : null}
      </View>
      {trailing ?? <Icon name="chevronRight" size={20} color={c.textMuted} />}
    </Pressable>
  );
}

// --- Disclosure ------------------------------------------------------------------

/** Show/hide section: a 56px summary row (title, optional summary line, chevron) with aria-expanded. */
export function Disclosure({
  title,
  summary,
  badge,
  initiallyOpen = false,
  children,
  titleWeight = 600,
  label,
}: {
  title: string;
  summary?: ReactNode;
  badge?: ReactNode;
  initiallyOpen?: boolean;
  children: ReactNode;
  titleWeight?: 400 | 500 | 600;
  /** Accessible name when it should differ from the visible title (kept for existing names). */
  label?: string;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const c = useColors();
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-expanded={open}
        onPress={() => setOpen(!open)}
        style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [styles.disclosure, (pressed || hovered) && { backgroundColor: c.surfaceSunken }]}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.disclosureTitle}>
            <AppText variant="subsection" weight={titleWeight} style={{ flexShrink: 1 }}>
              {title}
            </AppText>
            {badge}
          </View>
          {typeof summary === 'string' ? (
            <AppText variant="bodySm" tone="muted">
              {summary}
            </AppText>
          ) : (
            summary
          )}
        </View>
        <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
          <Icon name="chevronDown" size={20} color={c.textMuted} />
        </View>
      </Pressable>
      {open ? <View style={styles.disclosureBody}>{children}</View> : null}
    </View>
  );
}

/**
 * "How this is calculated": closed by default, a summary line ("Lahiri
 * ayanamsa · Asia/Kolkata"); the body (method lines, coordinates and a row
 * linking to About) is not rendered while closed.
 */
export function MethodPanel({ summary, lines, coords, onAbout }: { summary: string; lines: readonly string[]; coords: string; onAbout: () => void }) {
  const t = useT();
  const c = useColors();
  return (
    <Card padding="flush">
      <Disclosure title={t('common.showMethod')} summary={summary}>
        <View style={{ gap: space[2] }}>
          {lines.map((l) => (
            <View key={l} style={styles.bullet}>
              <AppText variant="body" aria-hidden tone="muted">
                •
              </AppText>
              <AppText variant="body" style={{ flex: 1 }}>
                {l}
              </AppText>
            </View>
          ))}
          <AppText variant="bodySm" tone="muted">
            {coords}
          </AppText>
        </View>
        <View style={[styles.methodAbout, { borderTopColor: c.divider }]}>
          <ListRow icon="about" title={t('ui.aboutTitle')} onPress={onAbout} />
        </View>
      </Disclosure>
    </Card>
  );
}

export const styles = StyleSheet.create({
  screen: { paddingHorizontal: layout.gutter.phone, paddingTop: space[6], paddingBottom: space[12], gap: space[6] },
  eyebrow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[1], rowGap: 2 },
  section: { gap: space[4], marginTop: space[2] },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3] },
  card: { borderRadius: radius.lg },
  padded: { padding: space[5], gap: space[3] },
  flush: { overflow: 'hidden' },
  button: {
    // Never wider than its row, so a long label (Hindi, or "Delete all my data from this device"
    // at 320-375) wraps inside the card instead of running past the screen edge.
    maxWidth: '100%',
    minHeight: minTouchTarget,
    paddingHorizontal: space[4],
    paddingVertical: space[2],
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space[2],
  },
  tertiary: { paddingHorizontal: space[2], alignSelf: 'flex-start' },
  iconButton: { width: minTouchTarget, height: minTouchTarget, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  badge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space[1], borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 2 },
  nowDot: { width: 6, height: 6, borderRadius: 3 },
  track: { flexDirection: 'row', flexWrap: 'wrap', padding: space[1], gap: space[1], borderRadius: radius.md },
  segment: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 96,
    minHeight: 40,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space[2],
    paddingHorizontal: space[3],
  },
  segmentCompact: { minWidth: 48, paddingHorizontal: space[2] },
  choice: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[1] },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  notice: { flexDirection: 'row', gap: space[3], paddingVertical: space[3], paddingHorizontal: space[4], borderRadius: radius.md },
  empty: { alignItems: 'center', paddingVertical: space[10], paddingHorizontal: space[6], gap: space[3] },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  listRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[3], paddingHorizontal: space[5] },
  disclosure: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingVertical: space[4], paddingHorizontal: space[5] },
  disclosureTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[2] },
  disclosureBody: { paddingHorizontal: space[5], paddingBottom: space[5], gap: space[3] },
  bullet: { flexDirection: 'row', gap: space[2] },
  // The About row runs edge to edge under the method text (cancels the body padding).
  methodAbout: { marginHorizontal: -space[5], marginBottom: -space[5], borderTopWidth: 1 },
});
