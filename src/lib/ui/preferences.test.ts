import { describe, expect, it } from 'vitest';
import {
  applyThemePreferences,
  defaultThemePreferences,
  loadThemePreferences,
  saveThemePreferences,
  THEME_STORAGE_KEY
} from './theme.js';
import {
  applyInterfaceMode,
  applyMotionPreference,
  defaultInterfacePreferences,
  loadInterfacePreferences,
  saveInterfacePreferences,
  INTERFACE_STORAGE_KEY
} from './preferences.js';

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key: string) { return values.get(key) ?? null; },
    setItem(key: string, value: string) { values.set(key, value); },
    values
  };
}

describe('local appearance preferences', () => {
  it('round-trips a theme without changing unrelated storage', () => {
    const storage = memoryStorage({ unrelated: 'preserved' });
    const preferences = defaultThemePreferences();
    preferences.mode = 'dark';
    preferences.preset = 'violet';
    saveThemePreferences(preferences, storage);
    expect(loadThemePreferences(storage)).toEqual(preferences);
    expect(storage.getItem('unrelated')).toBe('preserved');
  });

  it('falls back safely for malformed theme data and invalid colors', () => {
    const malformed = memoryStorage({ [THEME_STORAGE_KEY]: '{invalid' });
    expect(loadThemePreferences(malformed)).toEqual(defaultThemePreferences());

    const invalid = memoryStorage({
      [THEME_STORAGE_KEY]: JSON.stringify({
        mode: 'unknown',
        preset: 'custom',
        custom: { accent: 'red', background: '#123456', surface: 'url(x)', text: '#abcdef' }
      })
    });
    const loaded = loadThemePreferences(invalid);
    expect(loaded.mode).toBe('system');
    expect(loaded.preset).toBe('custom');
    expect(loaded.custom.accent).toBe('#0D9488');
    expect(loaded.custom.background).toBe('#123456');
    expect(loaded.custom.surface).toBe('#FFFFFF');
    expect(loaded.custom.text).toBe('#abcdef');
  });

  it('applies theme tokens and semantic dark-mode metadata', () => {
    const styles = new Map<string, string>();
    const root = {
      style: {
        colorScheme: '',
        setProperty(key: string, value: string) { styles.set(key, value); }
      },
      dataset: {} as Record<string, string>
    } as unknown as HTMLElement;
    const theme = defaultThemePreferences();
    theme.mode = 'dark';
    theme.preset = 'ocean';
    applyThemePreferences(theme, false, root);
    expect(root.dataset.theme).toBe('dark');
    expect(root.dataset.themePreset).toBe('ocean');
    expect(root.style.colorScheme).toBe('dark');
    expect(styles.get('--mx-accent')).toBe('#2563EB');
    expect(styles.get('--mx-background')).toBe('#10191D');
  });

  it('migrates the previous motion flag and persists search visibility', () => {
    expect(defaultInterfacePreferences(true)).toEqual({ animations: false, suggestedSearches: true, mode: 'simple' });
    const legacy = memoryStorage({ 'maxer-animations': 'off' });
    expect(loadInterfacePreferences(legacy)).toEqual({ animations: false, suggestedSearches: true, mode: 'simple' });

    const storage = memoryStorage();
    const preferences = { animations: false, suggestedSearches: false, mode: 'advanced' as const };
    saveInterfacePreferences(preferences, storage);
    expect(loadInterfacePreferences(storage)).toEqual(preferences);
    expect(loadInterfacePreferences(storage, true).animations).toBe(false);
    expect(storage.getItem('maxer-animations')).toBe('off');
    expect(storage.getItem(INTERFACE_STORAGE_KEY)).not.toBeNull();
  });

  it('applies the global interface detail mode', () => {
    const root = { dataset: {} as Record<string, string> } as unknown as HTMLElement;
    applyInterfaceMode('advanced', root);
    expect(root.dataset.uiMode).toBe('advanced');
  });

  it('sets the document motion data attribute', () => {
    const root = { dataset: {} as Record<string, string> } as unknown as HTMLElement;
    applyMotionPreference(false, root);
    expect(root.dataset.motion).toBe('off');
  });
});
