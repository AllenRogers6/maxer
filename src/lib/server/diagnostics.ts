import { appendFileSync, chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDataDirectory, getDatabase } from './db/index.js';

export type DiagnosticLevel = 'debug' | 'info' | 'warn' | 'error' | 'fatal';
type DiagnosticScope =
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
const MAX_MEMORY_EVENTS = 500;
const MAX_FALLBACK_FILE_BYTES = 2 * 1024 * 1024;
const MAX_RETENTION_DAYS = 14;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_STACK_LENGTH = 16000;
const MAX_DETAIL_DEPTH = 5;
const MAX_DETAIL_KEYS = 40;
const SECRET_KEY = /(?:password|passwd|token|secret|authorization|cookie|credential|api.?key|private.?key|session.?id|csrf|xsrf|otp|one.?time.?code|access.?key|refresh.?token|signature|answer|field.?value|input.?value|form.?data|request.?body|response.?body|payload|content|resume.?text|cover.?letter.?text|email.?body|phone.?number|date.?of.?birth|social.?security|ssn|full.?name|first.?name|last.?name|middle.?name|candidate|applicant|person.?name|street.?address|postal.?code|zip.?code|(?:user|owner|account|candidate|applicant|application|session|request|plugin|profile|jobposting|source)[_-]?id|employer|company|organization|organisation|school|salary|compensation|wage|birth|gender|ethnicity|nationality|location|address|city|state|country|age|race)/i;
const IDENTIFIER_KEY = /^(?:value|raw|text|body|headers?|url|uri|path|filename|prompt|label|name|email|phone|address|query|selector|html|dom|source|content|answer|fieldvalue)$/i;
const SAFE_STRING_DETAIL_KEYS = new Set([
  'provider','driver','runtime','origin','source','method','resourceType','failureCode','routeClass',
  'phase','requestMime','responseMime','responseErrorCategory','acceptSpec','exceptionName','errorType',
  'errorCode','host','taskType','scope','event','category','code','syscall','operation',
  'signal','type','consoleType','platform','runtimeVersion','nodeVersion','pythonVersion','browserVersion',
  'errorKind','severity','fieldType','controlType','sourceKind'
]);
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g;
const PHONE_RE = /(?<![\p{L}\p{N}])\+?\d[\d\s().-]{7,}\d(?![\p{L}\p{N}])/gu;
// oxlint-disable-next-line eslint/no-control-regex -- intentional control-character sanitization
const ANSI_ESCAPE_RE = /\u001B\[[0-?]*[ -/]*[@-~]/g;
const PERSONAL_NAME_LABEL_RE = /\b(?:applicant|candidate|user|owner|contact|customer|person|employee|student)(?:\s+name)?\s*(?:is|was|[:=])?\s+([A-Z][\p{L}'’’-]{1,40}(?:\s+[A-Z][\p{L}'’’-]{1,40}){0,2})\b/gu;
const SECRET_ASSIGNMENT_RE = /\b(access[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?id|request[_-]?id|password|passwd|token|secret|authorization|cookie|api[_-]?key|client[_-]?secret|private[_-]?key|csrf|xsrf|otp|email|phone|ssn|name|first[_-]?name|last[_-]?name|full[_-]?name|candidate|applicant|employer|company|organization|school|address|city|state|country|postal[_-]?code|zip[_-]?code|date[_-]?of[_-]?birth|salary|compensation|wage)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi;
const URL_RE = /\bhttps?:\/\/[^\s"'<>]+/gi;
const LOCAL_PATH_RE = /(?:\/(?:home|Users|private|tmp|var|mnt|etc|opt|root|run|workspace|workspaces|app|data)\/|[A-Z]:\\(?:Users|ProgramData)\\)[^\s"'<>),;]*/gi;
const LONG_SECRET_RE = /\b[A-Za-z0-9_./+-]{40,}\b/g;
const QUOTED_VALUE_RE = /(["'])[^"'\r\n]{2,160}\1/g;
const memory: DiagnosticEvent[] = [];
let memoryId = 0;
let fallbackLoadedPath = '';
let cleanupCounter = 0;
let processHooksInstalled = false;

export function sanitizeDiagnosticText(input: string, maximum = MAX_MESSAGE_LENGTH): string {
  let value = String(input ?? '').replace(ANSI_ESCAPE_RE, '').slice(0, Math.max(0, maximum * 4));
  value = value.replace(BEARER_RE, 'Bearer [redacted]');
  value = value.replace(JWT_RE, '[redacted-token]');
  value = value.replace(SECRET_ASSIGNMENT_RE, '$1$2[redacted]');
  value = value.replace(EMAIL_RE, '[redacted-email]');
  value = value.replace(PHONE_RE, '[redacted-phone]');
  value = value.replace(PERSONAL_NAME_LABEL_RE, (_match, name: string) => _match.replace(name, '[redacted-name]'));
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
  // oxlint-disable-next-line eslint/no-control-regex -- intentional control-character sanitization
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, maximum);
}

function safeEventName(value: string): string {
  return value.replace(/[^a-zA-Z0-9_.:-]+/g, '.').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '').slice(0, 120) || 'diagnostic.event';
}

export function sanitizeDiagnosticDetails(value: unknown, depth = 0): unknown {
  if (depth >= MAX_DETAIL_DEPTH) return undefined;
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return sanitizeDiagnosticText(value, 1000);
  if (Array.isArray(value)) {
    return value.slice(0, 30).flatMap((item) => {
      if (typeof item === 'string') return [];
      const safeItem = sanitizeDiagnosticDetails(item, depth + 1);
      return safeItem === undefined ? [] : [safeItem];
    });
  }
  if (typeof value !== 'object') return typeof value === 'undefined' ? undefined : sanitizeDiagnosticText(String(value), 300);
  const output: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>).slice(0, MAX_DETAIL_KEYS)) {
    if (SECRET_KEY.test(key) || IDENTIFIER_KEY.test(key)) continue;
    const safeKey = key.replace(/[^a-zA-Z0-9_.:-]/g, '_').slice(0, 80);
    if (Array.isArray(item)) {
      if (!['causes','attempts','codes','items'].includes(key)) continue;
      const safeItems: unknown[] = [];
      for (const entry of item.slice(0, 30)) {
        if (typeof entry === 'string') {
          if (key === 'causes') {
            const name = safeExceptionName(entry);
            if (name === entry) safeItems.push(name);
          } else if (key === 'codes') {
            const code = safeErrorCode(entry);
            if (code) safeItems.push(code);
          }
          continue;
        }
        if (key === 'causes' || key === 'codes') continue;
        const safeEntry = sanitizeDiagnosticDetails(entry, depth + 1);
        if (safeEntry !== undefined) safeItems.push(safeEntry);
      }
      if (safeItems.length) output[safeKey] = safeItems;
      continue;
    }
    if (typeof item === 'string') {
      if (key === 'exceptionName' || key === 'errorType') {
        const name = safeExceptionName(item);
        if (name === item) output[safeKey] = name;
        continue;
      }
      if (key === 'errorCode') {
        const code = safeErrorCode(item);
        if (code) output[safeKey] = code;
        continue;
      }
      if (!SAFE_STRING_DETAIL_KEYS.has(key)) continue;
    }
    const safeValue = sanitizeDiagnosticDetails(item, depth + 1);
    if (safeValue !== undefined) output[safeKey] = safeValue;
  }
  return output;
}
export function sanitizeDiagnosticStack(stack: string | null | undefined): string | null {
  if (!stack) return null;
  const output: string[] = [];
  for (const line of stack.split(/\r?\n/).slice(0, 160)) {
    const js = /^\s*at\s+(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line);
    if (js) {
      const fn = (js[1] ?? '').replace(/[^a-zA-Z0-9_$./<>:-]/g, '').slice(0, 100);
      const file = (js[2] ?? '').replace(/\\/g, '/').split('/').at(-1) ?? 'unknown';
      const row = Number(js[3]), column = Number(js[4]);
      if (/^[a-zA-Z0-9_+.-]{1,160}$/.test(file) && Number.isSafeInteger(row) && row > 0 && Number.isSafeInteger(column) && column > 0) {
        output.push('    at ' + (fn ? fn + ' (' : '') + file + ':' + row + ':' + column + (fn ? ')' : ''));
      }
      continue;
    }
    const py = /^\s*File\s+["']([^"']+)["'],\s+line\s+(\d+),\s+in\s+([a-zA-Z0-9_<>.-]+)/.exec(line);
    if (py) {
      const file = (py[1] ?? '').replace(/\\/g, '/').split('/').at(-1) ?? 'unknown';
      const row = Number(py[2]);
      if (/^[a-zA-Z0-9_.-]{1,160}$/.test(file) && Number.isSafeInteger(row) && row > 0) output.push('  File "' + file + '", line ' + row + ', in ' + (py[3] ?? '<unknown>'));
      continue;
    }
    if (/^\s*Traceback \(most recent call last\):\s*$/.test(line)) output.push('Traceback (most recent call last):');
    if (/^\s*During handling of the above exception, another exception occurred:\s*$/.test(line) ||
        /^\s*The above exception was the direct cause of the following exception:\s*$/.test(line)) output.push('Exception chaining:');
    const summary = /^\s*([A-Za-z_][A-Za-z0-9_.]*(?:Error|Exception|Failure|Interrupt|Exit))(?::.*)?\s*$/.exec(line);
    const summaryText = summary?.[1];
    if (summaryText) output.push(summaryText.slice(0, 120));
    if (output.length >= 80) break;
  }
  return output.length ? output.join('\n').slice(0, MAX_STACK_LENGTH) : null;
}

const SAFE_EXCEPTION_MESSAGES = [
  /^Cannot read properties of (?:undefined|null) \(reading '[A-Za-z_$][\w$]*'\)$/i,
  /^Maximum call stack size exceeded$/i,
  /^Unexpected end of JSON input$/i,
  /^Invalid URL$/i,
  /^Request failed with status code \d{3}$/i,
  /^Timeout \d+(?:ms| milliseconds?) exceeded$/i,
  /^net::ERR_[A-Z0-9_]+$/i,
  /^E(?:ACCES|ADDRINUSE|CONNREFUSED|CONNRESET|HOSTUNREACH|NETUNREACH|PIPE|TIMEDOUT|ETIMEDOUT|ECONNABORTED)(?: .*)?$/i,
  /^SQLITE_[A-Z_]+(?::.*)?$/i,
  /^The browser has been closed\.?$/i,
  /^Target page, context or browser has been closed\.?$/i,
  /^The operation was aborted\.?$/i,
  /^Aborted$/i,
  /^Invalid JSON(?: response)?\.?$/i,
  /^Unexpected token in JSON at position \d+$/i
];

export function sanitizeDiagnosticExceptionMessage(name: string, message: string, code?: string | null): string {
  const safeCode = safeErrorCode(code);
  if (safeCode) return safeExceptionName(name) + ' (' + safeCode + ')';
  if (SAFE_EXCEPTION_MESSAGES.some((pattern) => pattern.test(message))) {
    return message.slice(0, MAX_MESSAGE_LENGTH);
  }
  return 'Exception message withheld to protect personal data.';
}

function safeExceptionName(value: string): string {
  const knownNames = new Set([
    'Error','TypeError','RangeError','ReferenceError','SyntaxError','URIError','EvalError',
    'AggregateError','AbortError','TimeoutError','NetworkError','DOMException','NotAllowedError',
    'InvalidStateError','NotFoundError','SecurityError','DataCloneError','QuotaExceededError',
    'ValueError','KeyError','IndexError','AttributeError','RuntimeError','OSError','IOError',
    'PermissionError','FileNotFoundError','ConnectionError','ConnectionResetError','ConnectionRefusedError',
    'CancelledError','AssertionError','ImportError','ModuleNotFoundError','JSONDecodeError',
    'UnicodeDecodeError','UnicodeEncodeError','BrowserAssistanceError','BrowserSubmissionPayloadRejectedError'
  ]);
  return knownNames.has(value) ? value : 'Error';
}

function safeErrorCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const knownSystemCodes = new Set([
    'EACCES','EADDRINUSE','ECONNABORTED','ECONNREFUSED','ECONNRESET','EEXIST','EHOSTUNREACH',
    'EINTR','EINVAL','EIO','EISDIR','EMFILE','ENOENT','ENOSPC','ENOTDIR','ENOTEMPTY','ENOTFOUND',
    'ENOMEM','ENETUNREACH','ENOTSOCK','EPIPE','EPERM','ETIMEDOUT','EAI_AGAIN'
  ]);
  if (knownSystemCodes.has(value.toUpperCase())) return value.toUpperCase();
  const knownNodeCodes = new Set([
    'ERR_INVALID_ARG_TYPE','ERR_INVALID_ARG_VALUE','ERR_INVALID_URL','ERR_OUT_OF_RANGE',
    'ERR_MODULE_NOT_FOUND','ERR_UNKNOWN_FILE_EXTENSION','ERR_PACKAGE_PATH_NOT_EXPORTED',
    'ERR_PACKAGE_IMPORT_NOT_DEFINED','ERR_STREAM_WRITE_AFTER_END','ERR_HTTP_HEADERS_SENT',
    'ERR_HTTP_INVALID_STATUS_CODE','ERR_SOCKET_BAD_PORT','ERR_BUFFER_OUT_OF_BOUNDS',
    'ERR_WORKER_OUT_OF_MEMORY','ERR_UNHANDLED_ERROR','ERR_REQUIRE_ESM'
  ]);
  const knownSqliteCodes = new Set([
    'SQLITE_BUSY','SQLITE_CONSTRAINT','SQLITE_ERROR','SQLITE_MISMATCH','SQLITE_NOTADB',
    'SQLITE_CORRUPT','SQLITE_FULL','SQLITE_IOERR','SQLITE_READONLY','SQLITE_CANTOPEN',
    'SQLITE_LOCKED','SQLITE_SCHEMA','SQLITE_TOOBIG','SQLITE_NOMEM','SQLITE_INTERRUPT',
    'SQLITE_ABORT','SQLITE_PERM','SQLITE_AUTH'
  ]);
  const normalized = value.toUpperCase();
  if (knownNodeCodes.has(normalized) || knownSqliteCodes.has(normalized) ||
      /^HTTP_[1-5]\d\d$/.test(normalized)) return normalized;
  return null;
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
    const name = safeExceptionName(typeof item?.name === 'string' ? item.name : current instanceof Error ? current.constructor.name : 'Error');
    const message = typeof item?.message === 'string' ? item.message : typeof current === 'string' ? current : 'No exception message was provided.';
    if (depth === 0) {
      primaryName = sanitizeDiagnosticText(name, 100);
      primaryMessage = sanitizeDiagnosticExceptionMessage(name, message, typeof item?.code === 'string' ? item.code : null);
      primaryStack = typeof item?.stack === 'string' ? sanitizeDiagnosticStack(item.stack) : null;
      primaryCode = safeErrorCode(item?.code);
    } else {
      causes.push(name);
    }
    if (Array.isArray(item?.errors)) {
      for (const nested of item.errors.slice(0, 8)) {
        const nestedName = safeExceptionName(nested instanceof Error ? nested.name : 'NestedError');
        causes.push(nestedName);
      }
    }
    current = item?.cause;
  }
  return { name: primaryName, message: primaryMessage, stack: primaryStack, code: primaryCode, causes };
}

function pushMemory(event: DiagnosticEvent): void {
  memory.push(event);
  if (memory.length > MAX_MEMORY_EVENTS) memory.splice(0, memory.length - MAX_MEMORY_EVENTS);
}

function appendFallbackDiagnostic(event: DiagnosticEvent): void {
  try {
    const directory = getDataDirectory();
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    try { chmodSync(directory, 0o700); } catch { /* Ignore unsupported permission changes. */ }
    const file = join(directory, 'diagnostics-fallback.ndjson');
    try {
      if (statSync(file).size > MAX_FALLBACK_FILE_BYTES) writeFileSync(file, '', { mode: 0o600 });
    } catch { /* A missing fallback file is created by appendFileSync. */ }
    appendFileSync(file, JSON.stringify(event) + '\n', { encoding: 'utf8', mode: 0o600 });
    try { chmodSync(file, 0o600); } catch { /* Ignore unsupported permission changes. */ }
  } catch {
    // The bounded in-memory ring remains available as the last fallback.
  }
}

function ensureFallbackDiagnosticsLoaded(): void {
  const file = join(getDataDirectory(), 'diagnostics-fallback.ndjson');
  if (fallbackLoadedPath === file) return;
  fallbackLoadedPath = file;
  try {
    const info = statSync(file);
    if (!info.isFile() || info.size > MAX_FALLBACK_FILE_BYTES) return;
    const lines = readFileSync(file, 'utf8').split(/\\r?\\n/).filter(Boolean).slice(-MAX_MEMORY_EVENTS);
    const recovered: DiagnosticEvent[] = [];
    for (const line of lines) {
      try {
        const value: unknown = JSON.parse(line);
        if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
        const item = value as Record<string, unknown>;
        if (!Number.isSafeInteger(item.id) || Number(item.id) < 1_000_000_000 ||
          typeof item.occurredAt !== 'string' || !Number.isFinite(Date.parse(item.occurredAt)) ||
          !['debug', 'info', 'warn', 'error', 'fatal'].includes(String(item.level)) ||
          typeof item.scope !== 'string' || typeof item.event !== 'string' ||
          typeof item.message !== 'string') continue;
        const details = sanitizeDiagnosticDetails(item.details);
        recovered.push({
          id: Number(item.id),
          occurredAt: item.occurredAt,
          level: item.level as DiagnosticLevel,
          scope: safeEventName(item.scope),
          event: safeEventName(item.event),
          message: sanitizeDiagnosticText(item.message, MAX_MESSAGE_LENGTH),
          stack: typeof item.stack === 'string' ? sanitizeDiagnosticStack(item.stack) : null,
          details: details && typeof details === 'object' && !Array.isArray(details)
            ? details as Record<string, unknown>
            : {},
          traceId: typeof item.traceId === 'string' && /^[a-f0-9-]{16,64}$/i.test(item.traceId) ? item.traceId : null,
          requestId: typeof item.requestId === 'string' && /^[a-f0-9-]{16,64}$/i.test(item.requestId) ? item.requestId : null,
          durationMs: typeof item.durationMs === 'number' && Number.isFinite(item.durationMs)
            ? Math.max(0, Math.min(600000, Math.round(item.durationMs)))
            : null
        });
      } catch {
        // Skip malformed lines without preventing recovery of later events.
      }
    }
    for (const event of recovered) {
      pushMemory(event);
      memoryId = Math.max(memoryId, event.id - 1_000_000_000);
    }
  } catch {
    // A missing or inaccessible fallback file is not a diagnostics failure.
  }
}

export function recordDiagnostic(input: DiagnosticInput): DiagnosticEvent {
  ensureFallbackDiagnosticsLoaded();
  const level = input.level ?? 'info';
  const message = sanitizeDiagnosticText(input.message ?? '', MAX_MESSAGE_LENGTH);
  const stack = sanitizeDiagnosticStack(input.stack);
  const details = (sanitizeDiagnosticDetails(input.details ?? {}) ?? {}) as Record<string, unknown>;
  const timestamp = new Date().toISOString();
  const traceId = input.traceId && /^[a-f0-9-]{16,64}$/i.test(input.traceId) ? input.traceId : null;
  const requestId = input.requestId && /^[a-f0-9-]{16,64}$/i.test(input.requestId) ? input.requestId : null;
  const durationMs = typeof input.durationMs === 'number' && Number.isFinite(input.durationMs)
    ? Math.max(0, Math.min(600000, Math.round(input.durationMs)))
    : null;
  let id = 1_000_000_000 + (++memoryId);
  let persisted = false;
  try {
    const client = getDatabase().sqlite;
    const inserted = client.prepare(
      'INSERT INTO diagnostic_events (occurred_at,level,scope,event,message,stack,details_json,trace_id,request_id,duration_ms) VALUES (?,?,?,?,?,?,?,?,?,?)'
    ).run(timestamp, level, safeEventName(input.scope), safeEventName(input.event), message, stack,
      JSON.stringify(details), traceId, requestId, durationMs);
    id = Number(inserted.lastInsertRowid);
    persisted = true;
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
  if (!persisted) appendFallbackDiagnostic(event);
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
  ensureFallbackDiagnosticsLoaded();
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
    return [...persisted, ...fallback].toSorted((left, right) => left.id - right.id).slice(-limit);
  } catch {
    return memory.filter((entry) => entry.id > after &&
      (!options.level || entry.level === options.level) &&
      (!options.scope || entry.scope === options.scope)).slice(-limit);
  }
}

export function clearDiagnosticEvents(scope?: string): void {
  ensureFallbackDiagnosticsLoaded();
  try {
    const client = getDatabase().sqlite;
    if (scope) client.prepare('DELETE FROM diagnostic_events WHERE scope = ?').run(safeEventName(scope));
    else client.prepare('DELETE FROM diagnostic_events').run();
  } catch {
    // The in-memory ring buffer is still cleared below.
  }
  const fallbackPath = join(getDataDirectory(), 'diagnostics-fallback.ndjson');
  try {
    if (!scope) {
      writeFileSync(fallbackPath, '', { mode: 0o600 });
    } else {
      let fallback = '';
      try {
        if (statSync(fallbackPath).size <= MAX_FALLBACK_FILE_BYTES) {
          fallback = readFileSync(fallbackPath, 'utf8');
        }
      } catch {
        // A missing or unreadable fallback file has nothing safely removable.
      }
      const normalized = safeEventName(scope);
      const retained = fallback.split(/\r?\n/).filter((line) => {
        if (!line) return false;
        try {
          const parsed: unknown = JSON.parse(line);
          return !parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
            typeof (parsed as { scope?: unknown }).scope !== 'string' ||
            safeEventName((parsed as { scope: string }).scope) !== normalized;
        } catch {
          return true;
        }
      });
      writeFileSync(fallbackPath, retained.length ? retained.join('\n') + '\n' : '', { mode: 0o600 });
    }
    try { chmodSync(fallbackPath, 0o600); } catch { /* POSIX permissions are unavailable on Windows. */ }
  } catch {
    // Keep diagnostics clearing best-effort if fallback storage is unavailable.
  }
  if (scope) {
    const normalized = safeEventName(scope);
    for (let index = memory.length - 1; index >= 0; index -= 1) {
      if (memory[index]?.scope === normalized) memory.splice(index, 1);
    }
  } else {
    memory.length = 0;
  }
}

export function getDiagnosticSummary(options: {
  level?: DiagnosticLevel;
  scope?: string;
} = {}): {
  ensureFallbackDiagnosticsLoaded();
  total: number;
  byLevel: Record<DiagnosticLevel, number>;
  byScope: Record<string, number>;
  latestAt: string | null;
} {
  const byLevel: Record<DiagnosticLevel, number> = { debug: 0, info: 0, warn: 0, error: 0, fatal: 0 };
  const byScope: Record<string, number> = {};
  const matches = (event: DiagnosticEvent) =>
    (!options.level || event.level === options.level) &&
    (!options.scope || event.scope === options.scope);
  try {
    const client = getDatabase().sqlite;
    const clauses: string[] = [];
    const values: string[] = [];
    if (options.level) { clauses.push('level = ?'); values.push(options.level); }
    if (options.scope) { clauses.push('scope = ?'); values.push(options.scope); }
    const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
    const total = client.prepare('SELECT COUNT(*) AS count FROM diagnostic_events' + where)
      .get(...values) as { count: number };
    const levels = client.prepare('SELECT level, COUNT(*) AS count FROM diagnostic_events' + where + ' GROUP BY level')
      .all(...values) as Array<{ level: DiagnosticLevel; count: number }>;
    const scopes = client.prepare('SELECT scope, COUNT(*) AS count FROM diagnostic_events' + where + ' GROUP BY scope')
      .all(...values) as Array<{ scope: string; count: number }>;
    const latest = client.prepare('SELECT MAX(occurred_at) AS latestAt FROM diagnostic_events' + where)
      .get(...values) as { latestAt: string | null };
    for (const item of levels) byLevel[item.level] = item.count;
    for (const item of scopes) byScope[item.scope] = item.count;

    const fallback = memory.filter((event) => event.id >= 1_000_000_000 && matches(event));
    for (const event of fallback) {
      byLevel[event.level] += 1;
      byScope[event.scope] = (byScope[event.scope] ?? 0) + 1;
    }
    const fallbackLatest = fallback.map((event) => event.occurredAt).toSorted().at(-1) ?? null;
    const latestAt = fallbackLatest && (!latest.latestAt || fallbackLatest > latest.latestAt)
      ? fallbackLatest
      : latest.latestAt;
    return { total: total.count + fallback.length, byLevel, byScope, latestAt };
  } catch {
    const events = memory.filter(matches);
    for (const event of events) {
      byLevel[event.level] += 1;
      byScope[event.scope] = (byScope[event.scope] ?? 0) + 1;
    }
    return { total: events.length, byLevel, byScope, latestAt: events.map((event) => event.occurredAt).toSorted().at(-1) ?? null };
  }
}

export interface SafeConsoleErrorSummary {
  name: string;
  message: string;
  code: string | null;
  stack: string | null;
  argumentShapes: string[];
  causes: string[];
  sanitizedText: string;
}

function safeErrorLike(value: unknown): {
  name: string;
  message: string;
  code: string | null;
  stack: string | null;
  cause: unknown;
} | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as { name?: unknown; message?: unknown; code?: unknown; stack?: unknown; cause?: unknown };
  if (typeof item.message !== 'string' && typeof item.stack !== 'string' && typeof item.name !== 'string') return null;
  const name = safeExceptionName(typeof item.name === 'string' ? item.name : 'Error');
  return {
    name,
    message: typeof item.message === 'string'
      ? sanitizeDiagnosticExceptionMessage(name, item.message, typeof item.code === 'string' ? item.code : null)
      : 'Exception message withheld to protect personal data.',
    code: safeErrorCode(item.code),
    stack: typeof item.stack === 'string' ? sanitizeDiagnosticStack(item.stack) : null,
    cause: item.cause
  };
}

function consoleArgumentShape(value: unknown): string {
  if (value === null) return 'null';
  if (value instanceof Error) return 'Error<' + safeExceptionName(value.name) + '>';
  if (typeof value !== 'object') return typeof value;
  const keys = ['name', 'message', 'stack', 'code', 'cause'].filter((key) => {
    try { return key in (value as object); } catch { return false; }
  });
  const constructorName = (() => {
    try {
      const name = (value as { constructor?: { name?: unknown } }).constructor?.name;
      return typeof name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(name) ? name : 'Object';
    } catch { return 'Object'; }
  })();
  return constructorName + (keys.length ? '<' + keys.join(',') + '>' : '<no-error-fields>');
}

export function summarizeConsoleError(args: readonly unknown[]): SafeConsoleErrorSummary {
  const argumentShapes = args.slice(0, 12).map(consoleArgumentShape);
  const text = args.filter((item): item is string => typeof item === 'string').join('\n');
  const sanitizedText = sanitizeDiagnosticText(text, 1800);
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const seen = new Set<unknown>();
  const causes: string[] = [];
  const causeCodes: string[] = [];
  let selected: ReturnType<typeof safeErrorLike> = null;
  let current = args.find((item) => item instanceof Error) ?? args.find((item) => safeErrorLike(item) !== null);

  for (let depth = 0; current && depth < 6 && !seen.has(current); depth += 1) {
    if (typeof current === 'object') seen.add(current);
    const part = safeErrorLike(current);
    if (!part) break;
    if (!selected) selected = part;
    else causes.push(part.name);
    if (part.code) causeCodes.push(part.code);
    current = part.cause;
  }

  const codeCandidates = [
    ...(selected?.code ? [selected.code] : []),
    ...causeCodes,
    ...args.flatMap((item) => {
      if (item && typeof item === 'object' && 'code' in item) {
        const value = (item as { code?: unknown }).code;
        return typeof value === 'string' ? [value] : [];
      }
      return [];
    }),
    ...(text.match(/\b(?:ERR_[A-Z0-9_]+|SQLITE_[A-Z_]+|E[A-Z0-9_]+)\b/gi) ?? [])
  ];
  const code = codeCandidates.map(safeErrorCode).find((value) => value !== null) ?? null;

  if (selected) {
    return {
      name: selected.name,
      message: code && !selected.code ? sanitizeDiagnosticExceptionMessage(selected.name, selected.message, code) : selected.message,
      code,
      stack: selected.stack ?? sanitizeDiagnosticStack(text),
      argumentShapes,
      causes,
      sanitizedText
    };
  }

  const stack = sanitizeDiagnosticStack(text);
  let name = 'Error';
  let candidate = '';

  for (const line of lines) {
    const normalizedLine = line
      .replace(/^.*(?:Internal server error|Error when evaluating SSR module)\s*:\s*/i, '')
      .replace(/^\[[^\]]+\]\s*/, '');
    const named = /^(TypeError|ReferenceError|RangeError|SyntaxError|URIError|AggregateError|AbortError|TimeoutError|NetworkError|Error|DOMException|NotAllowedError|InvalidStateError|NotFoundError|SecurityError|DataCloneError|QuotaExceededError)\s*:\s*(.*)$/i.exec(normalizedLine);
    if (named) {
      name = safeExceptionName(named[1] ?? 'Error');
      candidate = named[2] ?? '';
      break;
    }
  }

  if (!candidate) {
    for (const line of [...lines].reverse()) {
      const stripped = line.replace(/^.*(?:Internal server error|Error when evaluating SSR module)\s*:\s*/i, '');
      if (SAFE_EXCEPTION_MESSAGES.some((pattern) => pattern.test(stripped))) {
        candidate = stripped;
        name = /^Cannot read properties of /i.test(stripped) ? 'TypeError'
          : /^Maximum call stack size exceeded$/i.test(stripped) ? 'RangeError' : 'Error';
        break;
      }
    }
  }

  return {
    name,
    message: sanitizeDiagnosticExceptionMessage(name, candidate, code),
    code,
    stack,
    argumentShapes,
    causes,
    sanitizedText
  };
}

export function installProcessDiagnostics(runtime: string): void {
  if (processHooksInstalled) return;
  processHooksInstalled = true;
  let pendingUnhandledRejection: Error | null = null;
  process.on('uncaughtExceptionMonitor', (error, origin) => {
    if (pendingUnhandledRejection === error) {
      pendingUnhandledRejection = null;
      return;
    }
    recordException(error, { scope: 'system', event: 'process.uncaught_exception', level: 'fatal', details: { origin, runtime } });
  });
  process.on('unhandledRejection', (reason) => {
    pendingUnhandledRejection = reason instanceof Error ? reason : new Error('Unhandled promise rejection.');
    recordException(reason, { scope: 'system', event: 'process.unhandled_rejection', level: 'fatal', details: { runtime } });
    queueMicrotask(() => { throw pendingUnhandledRejection ?? new Error('Unhandled promise rejection.'); });
  });
  process.on('warning', (warning) => {
    recordException(warning, { scope: 'system', event: 'process.warning', level: 'warn', details: { runtime } });
  });
  const originalConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    const summary = summarizeConsoleError(args);
    recordDiagnostic({
      scope: 'system',
      level: 'error',
      event: 'process.console_error',
      message: summary.name + ': ' + summary.message,
      stack: summary.stack,
      details: {
        runtime,
        argumentCount: args.length,
        exceptionName: summary.name,
        causes: summary.causes,
        ...(summary.code ? { errorCode: summary.code } : {})
      }
    });
    if (process.env.NODE_ENV === 'production') {
      originalConsoleError('[Maxer] console.error captured; raw arguments withheld.');
      return;
    }
    originalConsoleError('[Maxer] console.error captured:', summary.name + ': ' + summary.message);
    originalConsoleError('[Maxer] console.error argument shapes:', summary.argumentShapes.join(', ') || 'none');
    if (summary.sanitizedText) originalConsoleError('[Maxer] console.error sanitized details:', summary.sanitizedText);
    if (summary.stack) originalConsoleError(summary.stack);
  };
}
