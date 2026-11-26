export const BROWSER_CHANNELS = ['chromium', 'chrome', 'msedge'] as const;

export type BrowserChannel = (typeof BROWSER_CHANNELS)[number];

export function isBrowserChannel(value: unknown): value is BrowserChannel {
  return typeof value === 'string' && (BROWSER_CHANNELS as readonly string[]).includes(value);
}
