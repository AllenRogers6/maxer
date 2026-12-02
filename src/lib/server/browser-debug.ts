import { clearDiagnosticEvents, listDiagnosticEvents, recordDiagnostic } from './diagnostics.js';

export interface BrowserDebugEntry {
  id: number;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  scope: 'auto-apply' | 'browser';
  event: string;
  message: string;
  stack: string | null;
  details?: Record<string, string | number | boolean | null>;
}

export function recordBrowserDebug(
  enabled: boolean,
  scope: BrowserDebugEntry['scope'],
  event: string,
  details: Record<string, string | number | boolean | null> = {},
  level: BrowserDebugEntry['level'] = 'info'
): void {
  if (!enabled && level === 'info') return;
  recordDiagnostic({ scope, level, event, details });
}

export function listBrowserDebugEntries(after = 0): BrowserDebugEntry[] {
  const entries = [
    ...listDiagnosticEvents({ after, limit: 1000, scope: 'browser' }),
    ...listDiagnosticEvents({ after, limit: 1000, scope: 'auto-apply' })
  ].toSorted((left, right) => left.id - right.id).slice(-1000);
  return entries.map((entry) => ({
      id: entry.id,
      timestamp: entry.occurredAt,
      level: entry.level === 'fatal' ? 'error' : entry.level === 'debug' ? 'info' : entry.level,
      scope: entry.scope as BrowserDebugEntry['scope'],
      event: entry.event,
      message: entry.message,
      stack: entry.stack,
      ...(Object.keys(entry.details).length
        ? { details: entry.details as Record<string, string | number | boolean | null> }
        : {})
    }));
}

export function clearBrowserDebugEntries(): void {
  clearDiagnosticEvents('browser');
  clearDiagnosticEvents('auto-apply');
}
