export type ThemeMode = 'system' | 'light' | 'dark';
export type ThemePreset = 'teal' | 'ocean' | 'forest' | 'violet' | 'rose' | 'cobalt' | 'mint' | 'amber' | 'coral' | 'plum' | 'graphite' | 'ruby' | 'custom';

export interface ThemeColors {
  accent: string;
  background: string;
  surface: string;
  surfaceMuted: string;
  text: string;
  muted: string;
  border: string;
}

export interface ThemePreferences {
  mode: ThemeMode;
  preset: ThemePreset;
  custom: ThemeColors;
}

export const THEME_STORAGE_KEY = 'maxer-theme-v1';

export const THEME_PRESETS: Record<Exclude<ThemePreset, 'custom'>, { name: string; accent: string }> = {
  teal: { name: 'Teal', accent: '#0A786B' },
  ocean: { name: 'Ocean', accent: '#2563EB' },
  forest: { name: 'Forest', accent: '#23835B' },
  violet: { name: 'Violet', accent: '#7656C8' },
  rose: { name: 'Rose', accent: '#C34F74' },
  cobalt: { name: 'Cobalt', accent: '#3B5CCC' },
  mint: { name: 'Mint', accent: '#15846B' },
  amber: { name: 'Amber', accent: '#A16207' },
  coral: { name: 'Coral', accent: '#C65D42' },
  plum: { name: 'Plum', accent: '#8B5CF6' },
  graphite: { name: 'Graphite', accent: '#475569' },
  ruby: { name: 'Ruby', accent: '#B93854' }
};

const DEFAULT_COLORS: ThemeColors = {
  accent: '#0A786B',
  background: '#F3F6F4',
  surface: '#FFFFFF',
  surfaceMuted: '#EDF2EF',
  text: '#172B25',
  muted: '#53675F',
  border: '#D8E2DC'
};

export function defaultThemePreferences(): ThemePreferences {
  return { mode: 'system', preset: 'teal', custom: { ...DEFAULT_COLORS } };
}

const validHex = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

function linearChannel(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function hexChannels(value: string): [number, number, number] | null {
  if (!validHex(value)) return null;
  const digits = value.slice(1);
  return [
    Number.parseInt(digits.slice(0, 2), 16),
    Number.parseInt(digits.slice(2, 4), 16),
    Number.parseInt(digits.slice(4, 6), 16)
  ];
}

export function contrastRatio(foreground: string, background: string): number {
  if (!validHex(foreground) || !validHex(background)) return 1;
  const luminance = (value: string): number => {
    const channels = hexChannels(value);
    if (!channels) return 0;
    const red = linearChannel(channels[0] ?? 0);
    const green = linearChannel(channels[1] ?? 0);
    const blue = linearChannel(channels[2] ?? 0);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const first = luminance(foreground);
  const second = luminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

function mixHex(first: string, second: string, amount: number): string {
  const firstChannels = hexChannels(first);
  const secondChannels = hexChannels(second);
  if (!firstChannels || !secondChannels) return first;
  const mixChannel = (left: number, right: number) =>
    Math.round(left + (right - left) * amount);
  const channels = [
    mixChannel(firstChannels[0], secondChannels[0]),
    mixChannel(firstChannels[1], secondChannels[1]),
    mixChannel(firstChannels[2], secondChannels[2])
  ];
  return '#' + channels.map((channel) => channel.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function ensureContrast(foreground: string, background: string, minimum = 4.5): string {
  if (!validHex(foreground) || !validHex(background)) return '#152428';
  if (contrastRatio(foreground, background) >= minimum) return foreground;
  const dark = '#000000';
  const light = '#FFFFFF';
  const target = contrastRatio(dark, background) >= contrastRatio(light, background) ? dark : light;
  for (let step = 1; step <= 20; step += 1) {
    const candidate = mixHex(foreground, target, step / 20);
    if (contrastRatio(candidate, background) >= minimum) return candidate;
  }
  return target;
}

function ensureContrastOnAll(foreground: string, backgrounds: string[], minimum = 4.5): string {
  if (backgrounds.every((background) => contrastRatio(foreground, background) >= minimum)) return foreground;
  const candidates = ['#000000', '#FFFFFF'];
  const [target] = candidates.toSorted((left, right) =>
    Math.min(...backgrounds.map((background) => contrastRatio(right, background))) -
    Math.min(...backgrounds.map((background) => contrastRatio(left, background)))
  );
  if (!target) return '#000000';
  for (let step = 1; step <= 20; step += 1) {
    const candidate = mixHex(foreground, target, step / 20);
    if (backgrounds.every((background) => contrastRatio(candidate, background) >= minimum)) return candidate;
  }
  return target;
}
export function loadThemePreferences(storage?: Pick<Storage, 'getItem'>): ThemePreferences {
  const fallback = defaultThemePreferences();
  try {
    const raw = storage?.getItem(THEME_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ThemePreferences>;
    const custom: Partial<ThemeColors> = parsed.custom ?? {};
    const preset = parsed.preset && [...Object.keys(THEME_PRESETS), 'custom'].includes(parsed.preset)
      ? parsed.preset
      : 'teal';
    return {
      mode: parsed.mode === 'light' || parsed.mode === 'dark' ? parsed.mode : 'system',
      preset: preset as ThemePreset,
      custom: {
        accent: validHex(custom.accent) ? custom.accent : fallback.custom.accent,
        background: validHex(custom.background) ? custom.background : fallback.custom.background,
        surface: validHex(custom.surface) ? custom.surface : fallback.custom.surface,
        surfaceMuted: validHex(custom.surfaceMuted) ? custom.surfaceMuted : fallback.custom.surfaceMuted,
        text: validHex(custom.text) ? custom.text : fallback.custom.text,
        muted: validHex(custom.muted) ? custom.muted : fallback.custom.muted,
        border: validHex(custom.border) ? custom.border : fallback.custom.border
      }
    };
  } catch {
    return fallback;
  }
}

export function saveThemePreferences(value: ThemePreferences, storage?: Pick<Storage, 'setItem'>): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Browser storage can be unavailable.
  }
}

export function buildThemeVariables(value: ThemePreferences, systemDark = false): Record<string, string> {
  const dark = value.mode === 'dark' || (value.mode === 'system' && systemDark);
  const preset = value.preset === 'custom' ? null : THEME_PRESETS[value.preset];
  const selected = value.preset === 'custom'
    ? value.custom
    : {
        ...DEFAULT_COLORS,
        accent: preset?.accent ?? DEFAULT_COLORS.accent,
        background: dark ? '#13191E' : '#F3F6F4',
        surface: dark ? '#1C252C' : '#FFFFFF',
        surfaceMuted: dark ? '#25313A' : '#EDF2EF',
        text: dark ? '#E7EDF2' : '#172B25',
        muted: dark ? '#ABB8C3' : '#53675F',
        border: dark ? '#34424D' : '#D8E2DC'
      };

  const readableSurfaces = [selected.background, selected.surface, selected.surfaceMuted];
  const text = ensureContrastOnAll(selected.text, readableSurfaces);
  const muted = ensureContrastOnAll(selected.muted, readableSurfaces);
  const border = ensureContrastOnAll(selected.border, readableSurfaces, 3);
  const accentSoft = mixHex(selected.surface, selected.accent, 0.12);
  const accentStrong = ensureContrast(selected.accent, accentSoft);
  const accentForeground = ensureContrast('#FFFFFF', selected.accent);
  const success = dark ? '#B9E9C8' : '#17633F';
  const successForeground = ensureContrast('#FFFFFF', success);

  return {
    '--mx-accent': selected.accent,
    '--mx-accent-foreground': accentForeground,
    '--mx-accent-soft': accentSoft,
    '--mx-accent-strong': accentStrong,
    '--mx-accent-hover': 'color-mix(in srgb, ' + selected.accent + ' 86%, #000000)',
    '--mx-background': selected.background,
    '--mx-surface': selected.surface,
    '--mx-surface-muted': selected.surfaceMuted,
    '--mx-surface-elevated': selected.surface,
    '--mx-text': text,
    '--mx-muted': muted,
    '--mx-border': border,
    '--mx-border-strong': 'color-mix(in srgb, ' + border + ' 68%, ' + text + ')',
    '--mx-focus': ensureContrast(selected.accent, selected.surface, 3),
    '--mx-success': success,
    '--mx-success-foreground': successForeground,
    '--mx-success-soft': dark ? '#193D2D' : '#E7F5EC',
    '--mx-warning': dark ? '#F0D3A2' : '#81520B',
    '--mx-warning-soft': dark ? '#44331A' : '#FFF4E5',
    '--mx-danger': dark ? '#F3C1C5' : '#A52A31',
    '--mx-danger-foreground': ensureContrast('#FFFFFF', dark ? '#F3C1C5' : '#A52A31'),
    '--mx-danger-soft': dark ? '#482326' : '#FCEBEC',
    '--mx-info': dark ? '#C5D8FC' : '#244F9E',
    '--mx-info-soft': dark ? '#1D3150' : '#EAF2FF',
    '--mx-overlay': dark ? 'rgb(0 0 0 / 68%)' : 'rgb(14 30 34 / 48%)',
    '--mx-shadow': dark ? '0 16px 48px rgb(0 0 0 / 30%)' : '0 12px 36px rgb(21 55 51 / 8%)',
    '--mx-shadow-soft': dark ? '0 6px 22px rgb(0 0 0 / 22%)' : '0 6px 22px rgb(21 55 51 / 5%)',
    '--mx-shadow-popover': dark ? '0 20px 60px rgb(0 0 0 / 42%)' : '0 18px 48px rgb(21 55 51 / 16%)',
    '--mx-gradient-surface': selected.surfaceMuted,
  };
}

export function applyThemePreferences(value: ThemePreferences, systemDark = false, root?: HTMLElement): void {
  const element = root ?? (typeof document === 'undefined' ? undefined : document.documentElement);
  if (!element) return;
  const dark = value.mode === 'dark' || (value.mode === 'system' && systemDark);
  for (const [key, token] of Object.entries(buildThemeVariables(value, systemDark))) {
    element.style.setProperty(key, token);
  }
  element.dataset.theme = dark ? 'dark' : 'light';
  element.dataset.themePreset = value.preset;
  element.style.colorScheme = dark ? 'dark' : 'light';
}
