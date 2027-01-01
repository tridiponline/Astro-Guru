/**
 * Astro Guru design tokens, shared by web (CSS custom properties) and mobile
 * (plain objects). Palette: warm marigold/saffron accent for daylight, deep
 * indigo for night, calm neutral surfaces. Every text/background pairing is
 * checked for WCAG 2.2 AA contrast in the test suite; status colours are
 * always paired with an icon or label, never used alone.
 */

export type ThemeName = 'light' | 'dark';

export interface ColorScheme {
  background: string;
  surface: string;
  surfaceRaised: string;
  /** Quiet panels, segmented-control track, skeletons, the companion context block, icon circles. */
  surfaceSunken: string;
  border: string;
  /** Decorative hairline. Never the only boundary of a control or indicator of state (WCAG 1.4.11): use `border`. */
  divider: string;
  text: string;
  textMuted: string;
  accent: string;
  onAccent: string;
  accentSoft: string;
  onAccentSoft: string;
  /** On night surfaces never use `focus`, `link` or `accent` (2.45:1 in light theme). */
  night: string;
  onNight: string;
  /** Top stop of the sky gradient (`nightDeep` to `night`). */
  nightDeep: string;
  /** Terms, secondary text and icons on night. */
  onNightMuted: string;
  /** "Now" dot and sun marker on night. */
  accentOnNight: string;
  /** Focus ring inside night surfaces. */
  focusOnNight: string;
  auspicious: string;
  auspiciousSoft: string;
  neutral: string;
  neutralSoft: string;
  inauspicious: string;
  inauspiciousSoft: string;
  focus: string;
  link: string;
}

export const colors: Record<ThemeName, ColorScheme> = {
  light: {
    background: '#FBF8F3',
    surface: '#FFFFFF',
    surfaceRaised: '#FFFFFF',
    surfaceSunken: '#F3EEE6',
    border: '#8A8178',
    divider: '#E8E1D6',
    text: '#1F1A17',
    textMuted: '#5C534C',
    accent: '#A34700',
    onAccent: '#FFFFFF',
    accentSoft: '#FCE9D6',
    onAccentSoft: '#6B2E00',
    night: '#1E2350',
    onNight: '#F3F1FF',
    nightDeep: '#121638',
    onNightMuted: '#C9C6EE',
    accentOnNight: '#FFB061',
    focusOnNight: '#8AB4FF',
    auspicious: '#1E6B3A',
    auspiciousSoft: '#E3F3E8',
    neutral: '#6A5300',
    neutralSoft: '#FAF0CC',
    inauspicious: '#A1262C',
    inauspiciousSoft: '#FBE5E5',
    focus: '#1B5FC1',
    link: '#1B5FC1',
  },
  dark: {
    background: '#14121A',
    surface: '#1D1A24',
    surfaceRaised: '#26222F',
    surfaceSunken: '#100E15',
    border: '#8E8799',
    divider: '#38333F',
    text: '#F4F1EC',
    textMuted: '#C2BBB2',
    accent: '#FFB061',
    onAccent: '#2A1400',
    accentSoft: '#3D2612',
    onAccentSoft: '#FFD7AE',
    night: '#2B3170',
    onNight: '#F3F1FF',
    nightDeep: '#1C2152',
    onNightMuted: '#C9C6EE',
    accentOnNight: '#FFB061',
    focusOnNight: '#8AB4FF',
    auspicious: '#7FD69A',
    auspiciousSoft: '#163221',
    neutral: '#E8C95C',
    neutralSoft: '#352C0F',
    inauspicious: '#FF9A9E',
    inauspiciousSoft: '#3A1719',
    focus: '#8AB4FF',
    link: '#8AB4FF',
  },
};

/** Pairs that must meet contrast (foreground, background, minimum ratio). */
export const CONTRAST_PAIRS: ReadonlyArray<[keyof ColorScheme, keyof ColorScheme, number]> = [
  ['text', 'background', 4.5],
  ['text', 'surface', 4.5],
  ['text', 'surfaceRaised', 4.5],
  ['textMuted', 'background', 4.5],
  ['textMuted', 'surface', 4.5],
  ['onAccent', 'accent', 4.5],
  ['onAccentSoft', 'accentSoft', 4.5],
  ['accent', 'surface', 4.5],
  ['onNight', 'night', 4.5],
  ['auspicious', 'auspiciousSoft', 4.5],
  ['auspicious', 'surface', 4.5],
  ['neutral', 'neutralSoft', 4.5],
  ['neutral', 'surface', 4.5],
  ['inauspicious', 'inauspiciousSoft', 4.5],
  ['inauspicious', 'surface', 4.5],
  ['link', 'surface', 4.5],
  ['link', 'background', 4.5],
  ['focus', 'background', 3],
  ['border', 'surface', 3],
  ['border', 'background', 3],
  // Quiet Sky additions (docs/DESIGN.md §1.4)
  ['text', 'surfaceSunken', 4.5],
  ['textMuted', 'surfaceSunken', 4.5],
  ['link', 'surfaceSunken', 4.5],
  ['border', 'surfaceSunken', 3],
  ['focus', 'surfaceSunken', 3],
  ['accent', 'surfaceSunken', 3],
  ['accent', 'background', 4.5],
  ['text', 'accentSoft', 4.5],
  ['textMuted', 'accentSoft', 4.5],
  ['accent', 'accentSoft', 3],
  ['link', 'accentSoft', 4.5],
  ['focus', 'accentSoft', 3],
  ['text', 'inauspiciousSoft', 4.5],
  ['textMuted', 'surfaceRaised', 4.5],
  ['accent', 'surfaceRaised', 4.5],
  ['border', 'surfaceRaised', 3],
  ['onNight', 'nightDeep', 4.5],
  ['onNightMuted', 'night', 4.5],
  ['onNightMuted', 'nightDeep', 4.5],
  ['accentOnNight', 'night', 3],
  ['accentOnNight', 'nightDeep', 3],
  ['focusOnNight', 'night', 3],
  ['focusOnNight', 'nightDeep', 3],
];

export const space = { 0: 0, 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48, 16: 64 } as const;
export const radius = { sm: 6, md: 10, lg: 16, pill: 999 } as const;

export const font = {
  /**
   * Bundled fonts, all SIL Open Font License 1.1, served by the app itself (no
   * font CDN): Inter for text, Fraunces for display headings, Noto Sans
   * Devanagari for Hindi. Web loads the @fontsource-variable packages; mobile
   * loads the static faces in `native` through expo-font. Bundling them makes
   * screenshots identical on every machine.
   */
  family: {
    sans: '"Inter Variable", "Noto Sans Devanagari Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    display: '"Fraunces Variable", "Noto Sans Devanagari Variable", Georgia, "Times New Roman", serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    /** Display roles in Hindi: Noto Sans Devanagari 600 replaces Fraunces. */
    displayDevanagari: '"Noto Sans Devanagari Variable", "Inter Variable", system-ui, sans-serif',
  },
  /**
   * React Native has no font fallback chain and cannot synthesize weights from
   * one static file, so each weight is its own family name (the names that
   * @expo-google-fonts registers). Hindi text uses the Devanagari family, which
   * also covers Latin letters and digits.
   */
  native: {
    sans: { 400: 'Inter_400Regular', 500: 'Inter_500Medium', 600: 'Inter_600SemiBold', 700: 'Inter_700Bold' },
    devanagari: {
      400: 'NotoSansDevanagari_400Regular',
      500: 'NotoSansDevanagari_500Medium',
      600: 'NotoSansDevanagari_600SemiBold',
      700: 'NotoSansDevanagari_700Bold',
    },
    display: { 600: 'Fraunces_600SemiBold', 700: 'Fraunces_700Bold' },
  },
  size: { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, '2xl': 28, '3xl': 34, '4xl': 44 },
  weight: { regular: 400, medium: 500, semibold: 600, bold: 700 },
  lineHeight: { tight: 1.25, normal: 1.5, relaxed: 1.7 },
} as const;

// --- Type scale (docs/DESIGN.md §1.7) ----------------------------------------

export type TypeRole =
  | 'display'
  | 'title'
  | 'section'
  | 'subsection'
  | 'eyebrow'
  | 'bodyLg'
  | 'body'
  | 'bodySm'
  | 'label'
  | 'data'
  | 'dataLg'
  | 'caption'
  | 'badge';

/** Size and line height in px. */
export interface TypeStep {
  size: number;
  lineHeight: number;
}

export interface TypeSpec {
  /** 'display' means Fraunces in English and Noto Sans Devanagari in Hindi. */
  family: 'display' | 'sans';
  weight: 400 | 500 | 600;
  tabular?: boolean;
  /** Tracking in em. */
  en: { phone: TypeStep; tablet?: TypeStep; desktop?: TypeStep; tracking: number; uppercase?: boolean };
  /** Hindi: tracking 0, never uppercase. */
  hi: { phone: TypeStep; tablet?: TypeStep; desktop?: TypeStep };
}

const step = (size: number, lineHeight: number): TypeStep => ({ size, lineHeight });

export const typeScale: Record<TypeRole, TypeSpec> = {
  display: {
    family: 'display',
    weight: 600,
    en: { phone: step(28, 34), tablet: step(34, 40), desktop: step(44, 52), tracking: -0.01 },
    hi: { phone: step(28, 40), tablet: step(34, 46), desktop: step(44, 60) },
  },
  title: {
    family: 'display',
    weight: 600,
    en: { phone: step(28, 34), tablet: step(28, 34), desktop: step(34, 40), tracking: -0.005 },
    hi: { phone: step(28, 40), desktop: step(34, 46) },
  },
  section: { family: 'display', weight: 600, en: { phone: step(22, 28), tracking: 0 }, hi: { phone: step(22, 32) } },
  subsection: { family: 'sans', weight: 600, en: { phone: step(18, 24), tracking: 0 }, hi: { phone: step(18, 28) } },
  eyebrow: {
    family: 'sans',
    weight: 600,
    en: { phone: step(12, 16), tracking: 0.08, uppercase: true },
    hi: { phone: step(14, 22) },
  },
  bodyLg: { family: 'sans', weight: 400, en: { phone: step(18, 28), tracking: 0 }, hi: { phone: step(18, 30) } },
  body: { family: 'sans', weight: 400, en: { phone: step(16, 24), tracking: 0 }, hi: { phone: step(16, 26) } },
  bodySm: { family: 'sans', weight: 400, en: { phone: step(14, 20), tracking: 0 }, hi: { phone: step(14, 22) } },
  label: { family: 'sans', weight: 600, en: { phone: step(16, 22), tracking: 0 }, hi: { phone: step(16, 24) } },
  data: { family: 'sans', weight: 500, tabular: true, en: { phone: step(16, 24), tracking: 0 }, hi: { phone: step(16, 26) } },
  dataLg: {
    family: 'sans',
    weight: 600,
    tabular: true,
    en: { phone: step(22, 28), tracking: -0.005 },
    hi: { phone: step(22, 32) },
  },
  caption: { family: 'sans', weight: 500, en: { phone: step(12, 16), tracking: 0.01 }, hi: { phone: step(14, 20) } },
  badge: { family: 'sans', weight: 600, en: { phone: step(14, 20), tracking: 0 }, hi: { phone: step(14, 22) } },
};

export interface NativeTextStyle {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing?: number;
  fontVariant?: ['tabular-nums'];
  textTransform?: 'uppercase';
}

/** React Native style for a role. Family encodes the weight; never combine with fontWeight. */
export function nativeTextStyle(
  role: TypeRole,
  language: 'en' | 'hi',
  weight?: 400 | 500 | 600 | 700,
): NativeTextStyle {
  const spec = typeScale[role];
  const w = weight ?? spec.weight;
  let fontFamily: string;
  if (language === 'hi') fontFamily = font.native.devanagari[w];
  else if (spec.family === 'display') fontFamily = w >= 700 ? font.native.display[700] : font.native.display[600];
  else fontFamily = font.native.sans[w];
  const s = language === 'hi' ? spec.hi.phone : spec.en.phone;
  const out: NativeTextStyle = { fontFamily, fontSize: s.size, lineHeight: s.lineHeight };
  if (language === 'en' && spec.en.tracking !== 0) out.letterSpacing = Math.round(spec.en.tracking * s.size * 100) / 100;
  if (spec.tabular) out.fontVariant = ['tabular-nums'];
  if (language === 'en' && spec.en.uppercase) out.textTransform = 'uppercase';
  return out;
}

// --- Elevation, motion, layout (docs/DESIGN.md §1.5) ----------------------------

/** CSS box-shadow strings; React Native uses the same strings through `boxShadow`. */
export const elevation = {
  light: {
    1: '0 1px 2px rgba(31,26,23,0.04), 0 2px 12px rgba(31,26,23,0.05)',
    2: '0 2px 6px rgba(31,26,23,0.08), 0 12px 32px rgba(31,26,23,0.10)',
  },
  dark: {
    1: 'none',
    2: '0 2px 6px rgba(0,0,0,0.40), 0 12px 32px rgba(0,0,0,0.50)',
  },
} as const;

export const motion = {
  /** Durations in ms; apps must honour prefers-reduced-motion / reduce motion. */
  fast: 120,
  normal: 200,
  slow: 320,
  easing: 'cubic-bezier(0.2, 0, 0, 1)',
} as const;

/** Layout values in px (docs/DESIGN.md §1.2). */
export const layout = {
  container: 1152,
  measure: 704,
  gutter: { phone: 16, tablet: 24, desktop: 32 },
  header: { compact: 56, full: 64 },
  tabBar: 68,
  sectionGap: { phone: 32, tablet: 40, desktop: 48 },
  breakpoint: { phone: 640, desktop: 1024 },
  nativeMaxContent: 720,
} as const;

/** Minimum touch target (WCAG 2.5.8 AA is 24px; we use 44 for comfort). */
export const minTouchTarget = 44;

// --- WCAG contrast helpers -------------------------------------------------

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`Expected #RRGGBB, got ${hex}`);
  const n = parseInt(m[1]!, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

// --- Web output -------------------------------------------------------------

function kebab(s: string): string {
  return s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
}

/** CSS custom properties for a theme, e.g. `--ag-color-text: #1F1A17;`. */
export function cssVariables(theme: ThemeName): string {
  const lines: string[] = [];
  for (const [k, v] of Object.entries(colors[theme])) lines.push(`--ag-color-${kebab(k)}: ${v};`);
  for (const [k, v] of Object.entries(space)) lines.push(`--ag-space-${k}: ${v}px;`);
  for (const [k, v] of Object.entries(radius)) lines.push(`--ag-radius-${k}: ${v}px;`);
  for (const [k, v] of Object.entries(font.size)) lines.push(`--ag-font-size-${k}: ${v / 16}rem;`);
  lines.push(
    `--ag-font-sans: ${font.family.sans};`,
    `--ag-font-display: ${font.family.display};`,
    `--ag-font-mono: ${font.family.mono};`,
    `--ag-font-display-hi: ${font.family.displayDevanagari};`,
  );
  lines.push(`--ag-shadow-1: ${elevation[theme][1]};`, `--ag-shadow-2: ${elevation[theme][2]};`);
  lines.push(
    `--ag-motion-fast: ${motion.fast}ms;`,
    `--ag-motion-normal: ${motion.normal}ms;`,
    `--ag-motion-slow: ${motion.slow}ms;`,
    `--ag-ease: ${motion.easing};`,
  );
  lines.push(`--ag-container: ${layout.container / 16}rem;`, `--ag-measure: ${layout.measure / 16}rem;`, `--ag-tabbar: ${layout.tabBar}px;`);
  return lines.join('\n');
}

/** Full stylesheet: light by default, dark via prefers-color-scheme or [data-theme]. */
export function themeStylesheet(): string {
  const indent = (s: string) => s.split('\n').map((l) => `  ${l}`).join('\n');
  return [
    `:root, [data-theme="light"] {\n${indent(cssVariables('light'))}\n  color-scheme: light;\n}`,
    `@media (prefers-color-scheme: dark) {\n  :root:not([data-theme="light"]) {\n${indent(indent(cssVariables('dark')))}\n    color-scheme: dark;\n  }\n}`,
    `[data-theme="dark"] {\n${indent(cssVariables('dark'))}\n  color-scheme: dark;\n}`,
  ].join('\n\n');
}
