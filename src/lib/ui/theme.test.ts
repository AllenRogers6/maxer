import { describe, expect, it } from 'vitest';
import {
  buildThemeVariables,
  contrastRatio,
  defaultThemePreferences,
  ensureContrast,
  THEME_PRESETS,
  type ThemePreferences
} from './theme.js';

describe('theme contrast safeguards', () => {
  it('keeps default body and muted text at WCAG AA contrast on surfaces', () => {
    const variables = buildThemeVariables(defaultThemePreferences(), false);
    expect(contrastRatio(variables['--mx-text']!, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(variables['--mx-muted']!, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(variables['--mx-accent-strong']!, '#E7F5F3')).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps preset button labels and accent text at WCAG AA contrast', () => {
    for (const preset of Object.keys(THEME_PRESETS) as Array<keyof typeof THEME_PRESETS>) {
      const preferences: ThemePreferences = { ...defaultThemePreferences(), preset };
      for (const dark of [false, true]) {
        const variables = buildThemeVariables(preferences, dark);
        const surface = dark ? '#182428' : '#FFFFFF';
        expect(contrastRatio(variables['--mx-accent-foreground']!, variables['--mx-accent']!)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(variables['--mx-danger-foreground']!, variables['--mx-danger']!)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(variables['--mx-success-foreground']!, variables['--mx-success']!)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(variables['--mx-accent-strong']!, variables['--mx-accent-soft']!)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(variables['--mx-text']!, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps semantic text colors readable in light and dark modes', () => {
    for (const dark of [false, true]) {
      const variables = buildThemeVariables(defaultThemePreferences(), dark);
      const surface = dark ? '#182428' : '#FFFFFF';
      for (const key of ['--mx-text', '--mx-muted', '--mx-success', '--mx-warning', '--mx-danger', '--mx-info']) {
        expect(contrastRatio(variables[key]!, surface)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('replaces custom foreground colors that cannot meet the selected contrast target', () => {
    const preferences: ThemePreferences = {
      ...defaultThemePreferences(),
      preset: 'custom',
      custom: { ...defaultThemePreferences().custom, background: '#FFFFFF', surface: '#FFFFFF', text: '#EDEDED', muted: '#CCCCCC' }
    };
    const variables = buildThemeVariables(preferences);
    expect(contrastRatio(variables['--mx-text']!, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(variables['--mx-muted']!, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(ensureContrast('#FFFFFF', '#FFFFFF')).not.toBe('#FFFFFF');
  });
  it('exposes the extended palettes and compatibility tokens for legacy page styles', () => {
    expect(Object.keys(THEME_PRESETS)).toEqual(expect.arrayContaining([
      'teal', 'ocean', 'forest', 'violet', 'rose', 'cobalt',
      'mint', 'amber', 'coral', 'plum', 'graphite', 'ruby'
    ]));
    const variables = buildThemeVariables(defaultThemePreferences(), false);
    expect(variables['--surface']).toBe(variables['--mx-surface']);
    expect(variables['--panel']).toBe(variables['--mx-surface']);
    expect(variables['--surface-muted']).toBe(variables['--mx-surface-muted']);
    expect(variables['--text']).toBe(variables['--mx-text']);
    expect(variables['--muted']).toBe(variables['--mx-muted']);
    expect(variables['--border']).toBe(variables['--mx-border']);
    expect(variables['--border-color']).toBe(variables['--mx-border']);
  });
});
