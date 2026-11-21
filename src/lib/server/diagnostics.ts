import { getDatabase } from './db/index.js';

export type DiagnosticLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';
export type DiagnosticScope =
  | 'server' | 'http' | 'browser' | 'auto-apply' | 'browser-worker'
  | 'worker' | 'scheduler' | 'database' | 'security' | 'client' | 'system'
  | 'application' | 'local-ai' | 'plugins';

export interface DiagnosticEvent {
  id: number;
  occurredAt: string;
  level: DiagnosticLevel;
  scope: DiagnosticScope | string;
  event: string;
  message: string;
  stack: string | null;
  details: Record<string, unknown>;
  traceId: string | null;
  requestId: string | null;
  durationMs: number | null;
}

export interface DiagnosticInput {
  level?: DiagnosticLevel;
  scope: DiagnosticScope | string;
  event: string;
  message?: string;
  stack?: string | null;
  details?: unknown;
  traceId?: string | null;
  requestId?: string | null;
  durationMs?: number | null;
}

const MAX_EVENTS = 12000;
const MAX_RETENTION_DAYS = 14;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_STACK_LENGTH = 16000;
const MAX_DETAIL_DEPTH = 5;
const MAX_DETAIL_KEYS = 40;
const SECRET_KEY = /(?:password|passwd|token|secret|authorization|cookie|credential|api.?key|private.?key|session.?id|csrf|xsrf|otp|one.?time.?code|access.?key|refresh.?token|signature|answer|field.?value|input.?value|form.?data|request.?body|response.?body|payload|content|resume.?text|cover.?letter.?text|email.?body|phone.?number|date.?of.?birth|social.?security|ssn|full.?name|first.?name|last.?name|middle.?name|candidate|applicant|person.?name|street.?address|postal.?code|zip.?code|(?:user|owner|account|candidate|applicant|application|session|request|plugin|profile|jobposting|source)[_-]?id)/i;
const IDENTIFIER_KEY = /^(?:value|raw|text|body|headers?|url|uri|path|filename|prompt|label|name|email|phone|address|query|selector|html|dom|source|content|answer|fieldvalue)$/i;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g;
const PHONE_RE = /(?<![\p{L}\p{N}])\+?\d[\d\s().-]{7,}\d(?![\p{L}\p{N}])/gu;
const SECRET_ASSIGNMENT_RE = /\b(access[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?id|request[_-]?id|password|passwd|token|secret|authorization|cookie|api[_-]?key|client[_-]?secret|private[_-]?key|csrf|xsrf|otp|email|phone|ssn)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi;
const URL_RE = /\bhttps?:\/\/[^\s"'<>]+/gi;
const LOCAL_PATH_RE = /(?:\/(?:home|Users|private|tmp|var|mnt|etc|opt|root|run|workspace|workspaces|app|data)\/|[A-Z]:\\(?:Users|ProgramData)\\)[^\s"'<>),;]*/gi;
const LONG_SECRET_RE = /\b[A-Za-z0-9_./+-]{40,}\b/g;
const QUOTED_VALUE_RE = /(["'])[^"'\r\n]{2,160}\1/g;
const memory: DiagnosticEvent[] = [];
let memoryId = 0;
let cleanupCounter = 0;
let processHooksInstalled = false;

export function sanitizeDiagnosticText(input: string, maximum = MAX_MESSAGE_LENGTH): string {
  let value = String(input ?? '').slice(0, Math.max(0, maximum * 4));
  value = value.replace(BEARER_RE, 'Bearer [redacted]');
  value = value.replace(JWT_RE, '[redacted-token]');
  value = value.replace(SECRET_ASSIGNMENT_RE, '$1$2[redacted]');
  value = value.replace(EMAIL_RE, '[redacted-email]');
  value = value.replace(PHONE_RE, '[redacted-phone]');
  value = value.replace(URL_RE, (url) => {
    try {
      const parsed = new URL(url.replace(/[),.;]+$/, ''));
      return parsed.protocol + '//' + parsed.hostname + (parsed.port ? ':' + parsed.port : '') + '/[redacted]';
    } catch {
      return '[redacted-url]';
    }
  });
  value = value.replace(LOCAL_PATH_RE, '[redacted-local-path]');
  value = value.replace(LONG_SECRET_RE, (candidate) =>
    /^(?:[a-f0-9]{40,}|[A-Za-z0-9_-]{48,})$/i.test(candidate) ? '[redacted-token]' : candidate
  );
  value = value.replace(QUOTED_VALUE_RE, '$1[redacted]$1');
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, maximum);
}

function safeEventName(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.:-]+/g, '.').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 120) || 'diagnostic.event';
}

export function sanitizeDiagnosticDetails(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return sanitizeDiagnosticText(value, 1000);
  if (depth >= MAX_DETAIL_DEPTH) return '[max-depth]';
  if (Array.isArray(value)) return value.slice(0, 30).map((item) => sanitizeDiagnosticDetails(item, depth + 1));
  if (typeof value !== 'object') return typeof value === 'undefined' ? undefined : sanitizeDiagnosticText(String(value), 300);
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, MAX_DETAIL_KEYS)) {
    if (SECRET_KEY.test(key) || IDENTIFIER_KEY.test(key)) continue;
    const safeKey = key.replace(/[^a-zA-Z0-9_.:-]/g, '_').slice(0, 80);
    const safeValue = sanitizeDiagnosticDetails(item, depth + 1);
    if (safeValue !== undefined) output[safeKey] = safeValue;
  }
  return output;
}

function safeStack(stack: string | null | undefined): string | null {
  if (!stack) return null;
  const lines = stack.split(/\r?\n/).slice(0, 80).map((line) => {
    const sanitized = sanitizeDiagnosticText(line, 500);
    return sanitized.replace(/\s+at\s+(?:file:\/\/)?(?:[^()\s]+\/)?([^/\\():]+:\d+:\d+)(?:\s.*)?$/, '    at $1');
  });
  return lines.join('\n').slice(0, MAX_STACK_LENGTH);
}

function errorParts(error: unknown): {
  name: string;
  message: string;
  stack: string | null;
  code: string | null;
  causes: string[];
} {
  const seen = new Set<unknown>();
  const causes: string[] = [];
  let current: unknown = error;
  let primaryName = 'NonErrorThrown';
  let primaryMessage = 'An unknown exception was thrown.';
  let primaryStack: string | null = null;
  let primaryCode: string | null = null;
  for (let depth = 0; current && depth < 6 && !seen.has(current); depth += 1) {
    if (typeof current === 'object') seen.add(current);
    const item = current as { name?: unknown; message?: unknown; stack?: unknown; code?: unknown; cause?: unknown; errors?: unknown };
    const name = typeof item?.name === 'string' ? item.name : current instanceof Error ? current.constructor.name : 'Error';
    const message = typeof item?.message === 'string' ? item.message : typeof current === 'string' ? current : 'No exception message was provided.';
    if (depth === 0) {
      primaryName = sanitizeDiagnosticText(name, 100);
      primaryMessage = sanitizeDiagnosticText(message, MAX_MESSAGE_LENGTH);
      primaryStack = typeof item?.stack === 'string' ? safeStack(item.stack) : null;
      primaryCode = typeof item?.code === 'string' && /^[A-Z0-9_.-]{1,80}$/i.test(item.code) ? item.code : null;
    } else {
      causes.push(sanitizeDiagnosticText(name + ': ' + message, 500));
    }
    if (Array.isArray(item?.errors)) {
      for (const nested of item.errors.slice(0, 8)) {
        const nestedName = nested instanceof Error ? nested.name : 'NestedError';
        const nestedMessage = nested instanceof Error ? nested.message : 'Nested failure';
        causes.push(sanitizeDiagnosticText(nestedName + ': ' + nestedMessage, 500));
      }
    }
    current = item?.cause;
  }
  return { name: primaryName, message: primaryMessage, stack: primaryStack, code: primaryCode, causes };
}

function pushMemory(event: DiagnosticEvent): void {
  memory.push(event);
  if (memory.length > MAX_EVENTS) memory.splice(0, memory.length - MAX_EVENTS);
}

export function recordDiagnostic(input: DiagnosticInput): DiagnosticEvent {
  const level = input.level ?? 'info';
  const message = sanitizeDiagnosticText(input.message ?? '', MAX_MESSAGE_LENGTH);
  const stack = safeStack(input.stack);
  const details = (sanitizeDiagnosticDetails(input.details ?? {}) ?? {}) as Record<string, unknown>;
  const timestamp = new Date().toISOString();
  const traceId = input.traceId && /^[a-f0-9-]{16,64}$/i.test(input.traceId) ? input.traceId : null;
  const requestId = input.requestId && /^[a-f0-9-]{16,64}$/i.test(input.requestId) ? input.requestId : null;
  const durationMs = typeof input.durationMs === 'number' && Number.isFinite(input.durationMs)
    ? Math.max(0, Math.min(600000, Math.round(input.durationMs)))
    : null;
  let id = 1_000_000_000 + (++memoryId);
  try {
    const client = getDatabase().sqlite;
    const inserted = client.prepare(
      'INSERT INTO diagnostic_events (occurred_at,level,scope,event,message,stack,details_json,trace_id,request_id,duration_ms) VALUES (?,?,?,?,?,?,?,?,?,?)'
    ).run(timestamp, level, safeEventName(input.scope), safeEventName(input.event), message, stack,
      JSON.stringify(details), traceId, requestId, durationMs);
    id = Number(inserted.lastInsertRowid);
    cleanupCounter += 1;
    if (cleanupCounter >= 100) {
      cleanupCounter = 0;
      const cutoff = new Date(Date.now() - MAX_RETENTION_DAYS * 86400000).toISOString();
      client.prepare('DELETE FROM diagnostic_events WHERE occurred_at < ?').run(cutoff);
      client.prepare('DELETE FROM diagnostic_events WHERE id NOT IN (SELECT id FROM diagnostic_events ORDER BY id DESC LIMIT ?)').run(MAX_EVENTS);
    }
  } catch {
    // Diagnostics must remain available when the database is unavailable.
  }
  const event: DiagnosticEvent = {
    id, occurredAt: timestamp, level, scope: safeEventName(input.scope), event: safeEventName(input.event),
    message, stack, details, traceId, requestId, durationMs
  };
  pushMemory(event);
  return event;
}

export function recordException(
  error: unknown,
  context: Omit<DiagnosticInput, 'message' | 'stack' | 'level'> & { level?: DiagnosticLevel }
): DiagnosticEvent {
  const parts = errorParts(error);
  return recordDiagnostic({
    ...context,
    level: context.level ?? 'error',
    message: parts.name + ': ' + parts.message,
    stack: parts.stack,
    details: {
      ...(context.details && typeof context.details === 'object' && !Array.isArray(context.details)
        ? context.details as Record<string, unknown>
        : {}),
      exceptionName: parts.name,
      ...(parts.code ? { errorCode: parts.code } : {}),
      ...(parts.causes.length ? { causes: parts.causes } : {})
    }
  });
}

export function listDiagnosticEvents(options: {
  after?: number;
  limit?: number;
  level?: DiagnosticLevel;
  scope?: string;
} = {}): DiagnosticEvent[] {
  const after = Math.max(0, Math.floor(options.after ?? 0));
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 200)));
  try {
    const client = getDatabase().sqlite;
    const clauses = ['id > ?'];
    const values: Array<string | number> = [after];
    if (options.level) { clauses.push('level = ?'); values.push(options.level); }
    if (options.scope) { clauses.push('scope = ?'); values.push(options.scope); }
    const rows = client.prepare(
      'SELECT id,occurred_at AS occurredAt,level,scope,event,message,stack,details_json AS detailsJson,trace_id AS traceId,request_id AS requestId,duration_ms AS durationMs FROM diagnostic_events WHERE ' +
      clauses.join(' AND ') + ' ORDER BY id DESC LIMIT ?'
    ).all(...values, limit) as Array<Record<string, unknown>>;
    const persisted = rows.reverse().map((row) => {
      let details: Record<string, unknown> = {};
      try {
        const parsed: unknown = JSON.parse(String(row.detailsJson ?? '{}'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) details = parsed as Record<string, unknown>;
      } catch { /* Keep an empty details object for malformed historic rows. */ }
      return {
        id: Number(row.id),
        occurredAt: String(row.occurredAt),
        level: row.level as DiagnosticLevel,
        scope: String(row.scope),
        event: String(row.event),
        message: String(row.message ?? ''),
        stack: typeof row.stack === 'string' ? row.stack : null,
        details,
        traceId: typeof row.traceId === 'string' ? row.traceId : null,
        requestId: typeof row.requestId === 'string' ? row.requestId : null,
        durationMs: typeof row.durationMs === 'number' ? row.durationMs : null
      };
    });
    const fallback = memory.filter((entry) => entry.id >= 1_000_000_000 && entry.id > after &&
      (!options.level || entry.level === options.level) &&
      (!options.scope || entry.scope === options.scope));
    return [...persisted, ...fallback].sort((left, right) => left.id - right.id).slice(-limit);
  } catch {
    return memory.filter((entry) => entry.id > after &&
      (!options.level || entry.level === options.level) &&
      (!options.scope || entry.scope === options.scope)).slice(-limit);
  }
}

export function clearDiagnosticEvents(scope?: string): void {
  try {
    const client = getDatabase().sqlite;
    if (scope) client.prepare('DELETE FROM diagnostic_events WHERE scope = ?').run(safeEventName(scope));
    else client.prepare('DELETE FROM diagnostic_events').run();
  } catch {
    // The in-memory ring buffer is still cleared below.
  }
  if (scope) {
    const normalized = safeEventName(scope);
    for (let index = memory.length - 1; index >= 0; index -= 1) if (memory[index]!.scope === normalized) memory.splice(index, 1);
  } else {
    memory.length = 0;
  }
}

export function getDiagnosticSummary(): {
  total: number;
  byLevel: Record<DiagnosticLevel, number>;
  byScope: Record<string, number>;
  latestAt: string | null;
} {
  const byLevel: Record<DiagnosticLevel, number> = { debug: 0, info: 0, warn: 0, error: 0, fatal: 0 };
  const byScope: Record<string, number> = {};
  const events = listDiagnosticEvents({ limit: 500 });
  for (const event of events) {
    byLevel[event.level] += 1;
    byScope[event.scope] = (byScope[event.scope] ?? 0) + 1;
  }
  return { total: events.length, byLevel, byScope, latestAt: events.at(-1)?.occurredAt ?? null };
}

export function installProcessDiagnostics(runtime: string): void {
  if (processHooksInstalled) return;
  processHooksInstalled = true;
  process.on('uncaughtExceptionMonitor', (error, origin) => {
    recordException(error, { scope: 'system', event: 'process.uncaught_exception', level: 'fatal', details: { origin, runtime } });
  });
  process.on('unhandledRejection', (reason) => {
    recordException(reason, { scope: 'system', event: 'process.unhandled_rejection', level: 'fatal', details: { runtime } });
    queueMicrotask(() => { throw reason instanceof Error ? reason : new Error('Unhandled promise rejection.'); });
  });
  process.on('warning', (warning) => {
    recordException(warning, { scope: 'system', event: 'process.warning', level: 'warn', details: { runtime } });
  });
}
