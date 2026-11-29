const { contextBridge, ipcRenderer } = require('electron');

const countKeys = ['pausedCount', 'uncertainCount', 'preparedCount', 'submittedCount'];
const themeDefaults = {
  accent: '#0D9488',
  background: '#F4F7F8',
  surface: '#FFFFFF',
  surfaceMuted: '#EDF3F3',
  text: '#152428',
  muted: '#52666A',
  border: '#D9E4E3'
};
const themePresets = {
  teal: '#0D9488', ocean: '#2563EB', forest: '#23835B', violet: '#7656C8',
  rose: '#C34F74', cobalt: '#3B5CCC', mint: '#15846B', amber: '#A16207',
  coral: '#C65D42', plum: '#8B5CF6', graphite: '#475569', ruby: '#B93854'
};
const validHex = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

function readStoredJSON(key) {
  try {
    const raw = window.localStorage.getItem(key);
    const value = raw ? JSON.parse(raw) : {};
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function linearChannel(value) {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(value) {
  const channels = value.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16));
  return 0.2126 * linearChannel(channels[0]) +
    0.7152 * linearChannel(channels[1]) +
    0.0722 * linearChannel(channels[2]);
}

function contrastRatio(first, second) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function mixHex(first, second, amount) {
  const a = first.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16));
  const b = second.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16));
  return '#' + a.map((value, index) =>
    Math.round(value + (b[index] - value) * amount).toString(16).padStart(2, '0')
  ).join('').toUpperCase();
}

function ensureContrast(foreground, background, minimum = 4.5) {
  if (contrastRatio(foreground, background) >= minimum) return foreground;
  const target = contrastRatio('#000000', background) >= contrastRatio('#FFFFFF', background)
    ? '#000000' : '#FFFFFF';
  for (let step = 1; step <= 20; step += 1) {
    const candidate = mixHex(foreground, target, step / 20);
    if (contrastRatio(candidate, background) >= minimum) return candidate;
  }
  return target;
}

function ensureContrastOnAll(foreground, backgrounds) {
  if (backgrounds.every((background) => contrastRatio(foreground, background) >= 4.5)) return foreground;
  return ['#000000', '#FFFFFF'].sort((left, right) =>
    Math.min(...backgrounds.map((background) => contrastRatio(right, background))) -
    Math.min(...backgrounds.map((background) => contrastRatio(left, background)))
  )[0];
}

function resolveTheme() {
  const saved = readStoredJSON('maxer-theme-v1');
  const mode = saved.mode === 'light' || saved.mode === 'dark' ? saved.mode : 'system';
  const preset = Object.prototype.hasOwnProperty.call(themePresets, saved.preset) || saved.preset === 'custom'
    ? saved.preset : 'teal';
  const custom = saved.custom && typeof saved.custom === 'object' ? saved.custom : {};
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const dark = mode === 'dark' || (mode === 'system' && systemDark);
  const selected = preset === 'custom'
    ? {
        accent: validHex(custom.accent) ? custom.accent : themeDefaults.accent,
        background: validHex(custom.background) ? custom.background : themeDefaults.background,
        surface: validHex(custom.surface) ? custom.surface : themeDefaults.surface,
        surfaceMuted: validHex(custom.surfaceMuted) ? custom.surfaceMuted : themeDefaults.surfaceMuted,
        text: validHex(custom.text) ? custom.text : themeDefaults.text,
        muted: validHex(custom.muted) ? custom.muted : themeDefaults.muted,
        border: validHex(custom.border) ? custom.border : themeDefaults.border
      }
    : {
        ...themeDefaults,
        accent: themePresets[preset],
        background: dark ? '#10191D' : '#F4F7F8',
        surface: dark ? '#182428' : '#FFFFFF',
        surfaceMuted: dark ? '#202F34' : '#EDF3F3',
        text: dark ? '#EAF2F2' : '#152428',
        muted: dark ? '#B1C1C3' : '#52666A',
        border: dark ? '#33454A' : '#D9E4E3'
      };
  const surfaces = [selected.background, selected.surface, selected.surfaceMuted];
  const text = ensureContrastOnAll(selected.text, surfaces);
  const muted = ensureContrastOnAll(selected.muted, surfaces);
  const accentSoft = mixHex(selected.surface, selected.accent, 0.12);
  const accentStrong = ensureContrast(selected.accent, accentSoft);
  const accentForeground = ensureContrast('#FFFFFF', selected.accent);
  const success = dark ? '#B9E9C8' : '#17633F';
  const successForeground = ensureContrast('#FFFFFF', success);

  return {
    dark,
    preset,
    accent: selected.accent,
    background: selected.background,
    tokens: {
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
      '--mx-border': selected.border,
      '--mx-border-strong': 'color-mix(in srgb, ' + selected.border + ' 68%, ' + selected.text + ')',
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
      '--mx-gradient-surface': 'linear-gradient(120deg, ' + selected.surface + ', ' + selected.surfaceMuted + ')',
      '--ink': text,
      '--canvas': selected.background,
      '--accent': selected.accent,
      '--accent-strong': accentStrong,
      '--line': selected.border,
      '--shadow-card': dark ? '0 8px 28px rgb(0 0 0 / 20%)' : '0 8px 28px rgb(21 55 51 / 5%)',
      '--background': selected.background,
      '--surface': selected.surface,
      '--panel': selected.surface,
      '--surface-raised': selected.surface,
      '--surface-muted': selected.surfaceMuted,
      '--text': text,
      '--muted': muted,
      '--border': selected.border,
      '--border-color': selected.border,
      '--success': success,
      '--success-foreground': successForeground,
      '--warning': dark ? '#F0D3A2' : '#81520B',
      '--danger': dark ? '#F3C1C5' : '#A52A31',
      '--info': dark ? '#C5D8FC' : '#244F9E'
    }
  };
}

function resolveIconPreferences() {
  const value = readStoredJSON('maxer-material-icons-v1');
  const icons = {};
  const iconKeys = [
    'jobs', 'sources', 'insights', 'applications', 'accounts', 'profiles', 'resumes', 'vault',
    'settings', 'progress', 'search', 'autoApply', 'save', 'edit', 'delete', 'upload', 'requirements'
  ];
  for (const key of iconKeys) {
    if (typeof value[key] === 'string' && /^[a-z0-9_]{2,48}$/.test(value[key])) icons[key] = value[key];
  }
  return {
    style: value.style === 'outlined' || value.style === 'sharp' ? value.style : 'rounded',
    icons
  };
}

function applyStoredIconNames(root, preferences) {
  const apply = (element) => {
    if (!element || typeof element.getAttribute !== 'function') return;
    const key = element.getAttribute('data-icon-key');
    if (key && preferences.icons[key]) element.textContent = preferences.icons[key];
    for (const icon of element.querySelectorAll?.('.mx-icon[data-icon-key]') ?? []) {
      const nestedKey = icon.getAttribute('data-icon-key');
      if (nestedKey && preferences.icons[nestedKey]) icon.textContent = preferences.icons[nestedKey];
    }
  };

  for (const icon of root.querySelectorAll('.mx-icon[data-icon-key]')) apply(icon);
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) apply(node);
    }
  });
  observer.observe(root, { childList: true, subtree: true });
  return observer;
}

function applyInitialAppearance(root) {
  if (!root) return null;
  const theme = resolveTheme();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const interfacePreferences = readStoredJSON('maxer-interface-preferences-v1');
  let legacyAnimations = null;
  try { legacyAnimations = window.localStorage.getItem('maxer-animations'); } catch {}
  const animationsEnabled = (typeof interfacePreferences.animations === 'boolean'
    ? interfacePreferences.animations
    : legacyAnimations == null ? true : legacyAnimations === 'on') && !reducedMotion;
  const iconPreferences = resolveIconPreferences();

  for (const [name, value] of Object.entries(theme.tokens)) root.style.setProperty(name, value);
  root.style.backgroundColor = theme.background;
  root.style.color = theme.tokens['--mx-text'];
  root.dataset.theme = theme.dark ? 'dark' : 'light';
  root.dataset.themePreset = theme.preset;
  root.dataset.motion = animationsEnabled ? 'on' : 'off';
  root.dataset.uiMode = interfacePreferences.mode === 'advanced' ? 'advanced' : 'simple';
  root.dataset.iconStyle = iconPreferences.style;
  root.style.colorScheme = theme.dark ? 'dark' : 'light';

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme.background);
  ipcRenderer.send('maxer:theme', { accent: theme.accent, background: theme.background });
  return iconPreferences;
}

function startInitialAppearanceBootstrap() {
  const apply = () => {
    const root = document.documentElement;
    if (!root) return false;
    try {
      const iconPreferences = applyInitialAppearance(root);
      applyStoredIconNames(root, iconPreferences);
      return true;
    } catch {
      // The app.html bootstrap remains a browser-compatible fallback.
      return false;
    }
  };

  if (apply()) return;
  if (typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver(() => {
      if (apply()) observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
  }
}

startInitialAppearanceBootstrap();

contextBridge.exposeInMainWorld('maxerDesktop', {
  updateQueueStatus(status) {
    if (!status || typeof status !== 'object') return;
    if (countKeys.some((key) => !Number.isInteger(status[key]) || status[key] < 0 || status[key] > 10000)) return;
    ipcRenderer.send('maxer:queue-status', {
      pausedCount: status.pausedCount,
      uncertainCount: status.uncertainCount,
      preparedCount: status.preparedCount,
      submittedCount: status.submittedCount
    });
  },
  updateTheme(theme) {
    const isHexColor = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
    if (!theme || typeof theme !== 'object' || !isHexColor(theme.accent) || !isHexColor(theme.background)) return;
    ipcRenderer.send('maxer:theme', { accent: theme.accent, background: theme.background });
  },
  openNeedsYou() {
    ipcRenderer.send('maxer:open-needs-you');
  },
  configureDatabaseEncryption(enabled) {
    if (typeof enabled !== 'boolean') return Promise.reject(new Error('A boolean encryption setting is required.'));
    return ipcRenderer.invoke('maxer:configure-database-encryption', enabled);
  }
});
