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
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  onAccent: string;
  accentSoft: string;
  onAccentSoft: string;
  night: string;
  onNight: string;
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
    border: '#8A8178',
    text: '#1F1A17',
    textMuted: '#5C534C',
    accent: '#A34700',
    onAccent: '#FFFFFF',
    accentSoft: '#FCE9D6',
    onAccentSoft: '#6B2E00',
    night: '#1E2350',
    onNight: '#F3F1FF',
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
    border: '#8E8799',
    text: '#F4F1EC',
    textMuted: '#C2BBB2',
    accent: '#FFB061',
    onAccent: '#2A1400',
    accentSoft: '#3D2612',
    onAccentSoft: '#FFD7AE',
    night: '#2B3170',
    onNight: '#F3F1FF',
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
  size: { xs: 12, sm: 14, md: 16, lg: 18, xl: 22, '2xl': 28, '3xl': 34 },
  weight: { regular: 400, medium: 500, semibold: 600, bold: 700 },
  lineHeight: { tight: 1.25, normal: 1.5, relaxed: 1.7 },
} as const;

export const motion = {
  /** Durations in ms; apps must honour prefers-reduced-motion / reduce motion. */
  fast: 120,
  normal: 200,
  slow: 320,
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
  lines.push(`--ag-font-sans: ${font.family.sans};`, `--ag-font-display: ${font.family.display};`, `--ag-font-mono: ${font.family.mono};`);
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
