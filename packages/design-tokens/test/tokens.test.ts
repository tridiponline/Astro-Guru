import { describe, expect, it } from 'vitest';
import { CONTRAST_PAIRS, colors, contrastRatio, cssVariables, themeStylesheet } from '../src';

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
});
