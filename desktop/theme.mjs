const DEFAULT_ACCENT = '#0D9488';
const DEFAULT_BACKGROUND = '#F4F7F8';
const isHexColor = (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export function normalizeDesktopTheme(value, fallback = {}) {
  const fallbackAccent = isHexColor(fallback.accent) ? fallback.accent.toUpperCase() : DEFAULT_ACCENT;
  const fallbackBackground = isHexColor(fallback.background) ? fallback.background.toUpperCase() : DEFAULT_BACKGROUND;
  return {
    accent: isHexColor(value?.accent) ? value.accent.toUpperCase() : fallbackAccent,
    background: isHexColor(value?.background) ? value.background.toUpperCase() : fallbackBackground
  };
}

export function createTrayIconDataUrl(accent = DEFAULT_ACCENT) {
  const color = isHexColor(accent) ? accent.toUpperCase() : DEFAULT_ACCENT;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect width="32" height="32" rx="8" fill="${color}"/>
    <path d="M5 23V9.5c0-1.5 1.7-2.3 2.9-1.4L16 14.2l8.1-6.1c1.2-.9 2.9-.1 2.9 1.4V23h-5V14.1l-6 4.5-6-4.5V23Z" fill="#FFFFFF"/>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
