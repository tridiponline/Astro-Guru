import { describe, expect, it } from 'vitest';
import {
  CONTRAST_PAIRS,
  colors,
  contrastRatio,
  cssVariables,
  font,
  nativeTextStyle,
  themeStylesheet,
  typeScale,
  type TypeRole,
} from '../src';

describe('design tokens', () => {
  it('contrast helper matches known WCAG values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
  });

  for (const theme of ['light', 'dark'] as const) {
    it(`${theme} theme meets WCAG AA for every declared pair`, () => {
      const failures = CONTRAST_PAIRS.map(([fg, bg, min]) => ({
        pair: `${fg} on ${bg}`,
        ratio: contrastRatio(colors[theme][fg], colors[theme][bg]),
        min,
      })).filter((r) => r.ratio < r.min);
      expect(failures).toEqual([]);
    });
  }

  it('both themes define the same tokens', () => {
    expect(Object.keys(colors.dark).sort()).toEqual(Object.keys(colors.light).sort());
  });

  it('emits CSS custom properties for web', () => {
    expect(cssVariables('light')).toContain('--ag-color-text: #1F1A17;');
    expect(cssVariables('light')).toContain('--ag-color-on-accent: #FFFFFF;');
    const css = themeStylesheet();
    expect(css).toContain('@media (prefers-color-scheme: dark)');
    expect(css).toContain('[data-theme="dark"]');
  });

  for (const theme of ['light', 'dark'] as const) {
    it(`${theme} divider is a decorative hairline, never a control boundary`, () => {
      const c = colors[theme];
      const onSurface = contrastRatio(c.divider, c.surface);
      expect(onSurface).toBeGreaterThanOrEqual(1.2);
      expect(onSurface).toBeLessThan(3);
      expect(contrastRatio(c.divider, c.background)).toBeLessThan(3);
    });
  }

  it('declares the Quiet Sky contrast pairs', () => {
    const has = (fg: string, bg: string) => CONTRAST_PAIRS.some(([f, b]) => f === fg && b === bg);
    for (const [fg, bg] of [
      ['text', 'surfaceSunken'],
      ['accent', 'accentSoft'],
      ['onNightMuted', 'nightDeep'],
      ['focusOnNight', 'night'],
      ['accentOnNight', 'nightDeep'],
    ]) {
      expect(has(fg!, bg!), `${fg} on ${bg}`).toBe(true);
    }
  });

  it('every native text style uses a bundled font family', () => {
    const families = new Set<string>([
      ...Object.values(font.native.sans),
      ...Object.values(font.native.devanagari),
      ...Object.values(font.native.display),
    ]);
    for (const role of Object.keys(typeScale) as TypeRole[]) {
      for (const lang of ['en', 'hi'] as const) {
        for (const w of [undefined, 400, 500, 600, 700] as const) {
          const style = nativeTextStyle(role, lang, w);
          expect(families.has(style.fontFamily), `${role}/${lang}/${w}: ${style.fontFamily}`).toBe(true);
        }
      }
    }
  });

  it('native Hindi styles never track or uppercase, and Devanagari is at least 14px', () => {
    for (const role of Object.keys(typeScale) as TypeRole[]) {
      const hi = nativeTextStyle(role, 'hi');
      expect(hi.letterSpacing).toBeUndefined();
      expect(hi.textTransform).toBeUndefined();
      expect(hi.fontSize).toBeGreaterThanOrEqual(14);
    }
    expect(nativeTextStyle('eyebrow', 'en').textTransform).toBe('uppercase');
    expect(nativeTextStyle('data', 'en').fontVariant).toEqual(['tabular-nums']);
  });

  it('emits the Quiet Sky CSS variables', () => {
    for (const theme of ['light', 'dark'] as const) {
      const css = cssVariables(theme);
      expect(css).toContain('--ag-color-divider:');
      expect(css).toContain('--ag-color-surface-sunken:');
      expect(css).toContain('--ag-color-night-deep:');
      expect(css).toContain('--ag-color-on-night-muted:');
      expect(css).toContain('--ag-color-accent-on-night:');
      expect(css).toContain('--ag-color-focus-on-night:');
      expect(css).toContain('--ag-shadow-1:');
      expect(css).toContain('--ag-shadow-2:');
      expect(css).toContain('--ag-font-size-4xl: 2.75rem;');
      expect(css).toContain('--ag-font-display-hi:');
      expect(css).toContain('--ag-motion-fast: 120ms;');
      expect(css).toContain('--ag-ease: cubic-bezier(0.2, 0, 0, 1);');
      expect(css).toContain('--ag-container: 72rem;');
      expect(css).toContain('--ag-measure: 44rem;');
      expect(css).toContain('--ag-tabbar: 68px;');
    }
    expect(cssVariables('dark')).toContain('--ag-shadow-1: none;');
  });
});
