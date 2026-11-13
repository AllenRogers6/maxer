import { describe, expect, it } from 'vitest';
import { DEFAULT_ICONS, ICON_KEYS, loadIconPreferences, saveIconPreferences } from './icons.js';

describe('Material Symbols preferences', () => {
  it('provides rounded defaults for every configurable icon', () => {
    const preferences = loadIconPreferences({ getItem: () => null });
    expect(preferences.style).toBe('rounded');
    for (const key of ICON_KEYS) expect(preferences[key]).toBe(DEFAULT_ICONS[key]);
  });

  it('loads a selected symbol style and safe custom symbol names', () => {
    const preferences = loadIconPreferences({
      getItem: () => JSON.stringify({ style: 'outlined', autoApply: 'rocket_launch', jobs: '<script>' })
    });
    expect(preferences.style).toBe('outlined');
    expect(preferences.autoApply).toBe('rocket_launch');
    expect(preferences.jobs).toBe(DEFAULT_ICONS.jobs);
  });

  it('falls back to rounded for an unsupported symbol style', () => {
    expect(loadIconPreferences({ getItem: () => JSON.stringify({ style: 'comic' }) }).style).toBe('rounded');
  });

  it('persists user-selected style and symbols', () => {
    let stored = '';
    const preferences = { ...DEFAULT_ICONS, style: 'sharp' as const, autoApply: 'rocket_launch' };
    saveIconPreferences(preferences, { setItem: (_key, value) => { stored = value; } });
    expect(JSON.parse(stored)).toMatchObject({ style: 'sharp', autoApply: 'rocket_launch' });
  });
});
