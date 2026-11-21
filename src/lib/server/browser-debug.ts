export interface BrowserDebugEntry {
  id: number;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  scope: 'auto-apply' | 'browser';
  event: string;
  details?: Record<string, string | number | boolean | null>;
}
const MAX_ENTRIES = 1000;
const entries: BrowserDebugEntry[] = [];
let nextId = 1;
export function recordBrowserDebug(enabled: boolean, scope: BrowserDebugEntry['scope'], event: string, details: Record<string, string | number | boolean | null> = {}, level: BrowserDebugEntry['level'] = 'info'): void {
  if (!enabled) return;
  const safeDetails: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(details).slice(0, 20)) {
    if (/value|answer|email|phone|name|token|password|cookie|resume|file|content|text|query|secret|body|payload|url|path|label|header|authorization|raw/i.test(key)) continue;
    if (typeof value === 'string') safeDetails[key] = value.slice(0, 240);
    else if (typeof value === 'number' || typeof value === 'boolean' || value === null) safeDetails[key] = value;
  }
  entries.push({ id: nextId++, timestamp: new Date().toISOString(), level, scope, event: event.slice(0, 120), ...(Object.keys(safeDetails).length ? { details: safeDetails } : {}) });
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
}
export function listBrowserDebugEntries(after = 0): BrowserDebugEntry[] { return entries.filter(entry => entry.id > after).slice(-MAX_ENTRIES); }
export function clearBrowserDebugEntries(): void { entries.length = 0; }
