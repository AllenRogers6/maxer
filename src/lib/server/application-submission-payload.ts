import { isApplicationAdapterApiSubmissionPath, type ApplicationAdapterId } from '../application-adapters.js';
import { createHash, createHmac } from 'node:crypto';

interface SubmissionPayloadEntry {
  name: string;
  kind: 'text' | 'file';
  fingerprint: string;
  filename?: string;
  sizeBytes?: number;
  contentType?: string;
}

export interface SubmissionPayloadSnapshot {
  action: string;
  method: 'POST';
  enctype: 'multipart/form-data' | 'application/x-www-form-urlencoded' | 'application/json';
  entries: SubmissionPayloadEntry[];
  rawBodyFingerprint?: string;
  fingerprint: string;
}

export interface SubmissionPayloadRequest {
  url: string;
  method: string;
  contentType: string;
  body: Buffer;
}

export interface SubmissionPayloadComparison {
  matched: boolean;
  reason: string | null;
}

type CapturedSubmissionPayloadEntry =
  | { name: string; kind: 'text'; value: string }
  | { name: string; kind: 'file'; sha256: string; filename: string; sizeBytes: number; contentType: string };

export interface CapturedSubmissionPayload {
  action: string;
  method: 'POST';
  enctype: SubmissionPayloadSnapshot['enctype'];
  entries: CapturedSubmissionPayloadEntry[];
}

type ParsedPayloadEntry =
  | { name: string; kind: 'text'; value: string }
  | { name: string; kind: 'file'; filename: string; sizeBytes: number; contentType: string; bytes: Buffer };

const MAX_SUBMISSION_BODY_BYTES = 120_000_000;
const MAX_SUBMISSION_ENTRIES = 200;
const MAX_FIELD_NAME_LENGTH = 512;
const MAX_FIELD_VALUE_BYTES = 8_000_000;

function normalizedContentType(value: string): string {
  return value.split(';', 1)[0]?.trim().toLowerCase() ?? '';
}

function hmac(secret: Buffer, value: string | Buffer): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

function canonicalEntry(entry: SubmissionPayloadEntry): string {
  return JSON.stringify(entry.kind === 'file'
    ? [entry.name, entry.kind, entry.fingerprint, entry.filename, entry.sizeBytes, normalizedContentType(entry.contentType ?? '')]
    : [entry.name, entry.kind, entry.fingerprint]);
}

function canonicalEntries(entries: readonly SubmissionPayloadEntry[]): string[] {
  return entries.map(canonicalEntry);
}

export function createSubmissionPayloadFingerprint(
  snapshot: Omit<SubmissionPayloadSnapshot, 'fingerprint'>
): string {
  return createHash('sha256').update(JSON.stringify([
    snapshot.action,
    snapshot.method,
    snapshot.enctype,
    canonicalEntries(snapshot.entries),
    snapshot.rawBodyFingerprint ?? null
  ])).digest('hex');
}

export function createSubmissionPayloadSnapshot(
  captured: CapturedSubmissionPayload,
  secretHex: string
): SubmissionPayloadSnapshot | null {
  if (!/^[a-f0-9]{64}$/i.test(secretHex) || !captured.entries.length ||
      captured.entries.length > MAX_SUBMISSION_ENTRIES) return null;
  const secret = Buffer.from(secretHex, 'hex');
  let totalTextBytes = 0;
  let totalFileBytes = 0;
  const entries: SubmissionPayloadEntry[] = [];
  for (const entry of captured.entries) {
    if (!entry.name || entry.name.length > MAX_FIELD_NAME_LENGTH) return null;
    if (entry.kind === 'text') {
      const size = Buffer.byteLength(entry.value, 'utf8');
      totalTextBytes += size;
      if (size > MAX_FIELD_VALUE_BYTES) return null;
      entries.push({ name: entry.name, kind: 'text', fingerprint: hmac(secret, entry.value) });
    } else {
      if (!/^[a-f0-9]{64}$/i.test(entry.sha256) || !Number.isSafeInteger(entry.sizeBytes) ||
          entry.sizeBytes < 0 || entry.filename.length > 1024) return null;
      totalFileBytes += entry.sizeBytes;
      entries.push({
        name: entry.name,
        kind: 'file',
        fingerprint: hmac(secret, entry.sha256.toLowerCase()),
        filename: entry.filename,
        sizeBytes: entry.sizeBytes,
        contentType: normalizedContentType(entry.contentType) || 'application/octet-stream'
      });
    }
  }
  if (totalTextBytes > 8_000_000 || totalFileBytes > 100_000_000) return null;
  const snapshot = {
    action: captured.action,
    method: captured.method,
    enctype: captured.enctype,
    entries
  };
  return { ...snapshot, fingerprint: createSubmissionPayloadFingerprint(snapshot) };
}

function dispositionParameter(value: string, parameter: string): string | null {
  const match = new RegExp('(?:^|;)\\s*' + parameter + '="((?:\\\\.|[^"])*)"', 'i').exec(value);
  return match?.[1]?.replace(/\\(.)/g, '$1') ?? null;
}

function parseMultipart(body: Buffer, contentType: string): ParsedPayloadEntry[] | null {
  const boundaryMatch = /(?:^|;)\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const boundary = boundaryMatch?.[1] ?? boundaryMatch?.[2];
  if (!boundary || boundary.length > 200 || /[\r\n]/.test(boundary)) return null;

  const delimiter = Buffer.from('--' + boundary, 'ascii');
  const partDelimiter = Buffer.from('\r\n--' + boundary, 'ascii');
  const headerSeparator = Buffer.from('\r\n\r\n');
  let cursor = body.indexOf(delimiter);
  if (cursor !== 0) return null;
  const entries: ParsedPayloadEntry[] = [];

  while (cursor >= 0) {
    cursor += delimiter.length;
    if (body.subarray(cursor, cursor + 2).toString('ascii') === '--') {
      const trailer = body.subarray(cursor + 2).toString('ascii');
      return /^[\r\n]*$/.test(trailer) && entries.length <= MAX_SUBMISSION_ENTRIES ? entries : null;
    }
    if (body.subarray(cursor, cursor + 2).toString('ascii') !== '\r\n') return null;
    cursor += 2;

    const headerEnd = body.indexOf(headerSeparator, cursor);
    if (headerEnd < 0 || headerEnd - cursor > 16_384) return null;
    const headerText = body.subarray(cursor, headerEnd).toString('utf8');
    const disposition = /^content-disposition:\s*form-data\s*;[^\r\n]*$/im.exec(headerText)?.[0];
    if (!disposition) return null;
    const name = dispositionParameter(disposition, 'name');
    if (!name || name.length > MAX_FIELD_NAME_LENGTH) return null;
    const filename = dispositionParameter(disposition, 'filename');
    const contentStart = headerEnd + headerSeparator.length;
    let nextBoundary = -1;
    let searchFrom = contentStart;
    while (searchFrom < body.length) {
      const candidate = body.indexOf(partDelimiter, searchFrom);
      if (candidate < 0) break;
      const suffix = body.subarray(candidate + partDelimiter.length, candidate + partDelimiter.length + 2).toString('ascii');
      if (suffix === '\r\n' || suffix === '--') {
        nextBoundary = candidate;
        break;
      }
      searchFrom = candidate + 2;
    }
    if (nextBoundary < 0) return null;
    const contentEnd = nextBoundary;
    if (contentEnd < contentStart) return null;
    const bytes = body.subarray(contentStart, contentEnd);
    if (bytes.length > MAX_SUBMISSION_BODY_BYTES) return null;

    if (filename !== null) {
      const rawType = /^content-type:\s*([^\r\n]+)/im.exec(headerText)?.[1] ?? 'application/octet-stream';
      entries.push({
        name,
        kind: 'file',
        filename,
        sizeBytes: bytes.length,
        contentType: normalizedContentType(rawType) || 'application/octet-stream',
        bytes
      });
    } else {
      if (bytes.length > MAX_FIELD_VALUE_BYTES) return null;
      const value = bytes.toString('utf8');
      if (!Buffer.from(value, 'utf8').equals(bytes)) return null;
      entries.push({ name, kind: 'text', value });
    }
    if (entries.length > MAX_SUBMISSION_ENTRIES) return null;
    cursor = nextBoundary + 2;
  }
  return null;
}

function parseJsonPayload(body: Buffer): ParsedPayloadEntry[] | null {
  if (!body.length || body.length > 8_000_000) return null;
  const text = body.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(body)) return null;
  let value: unknown;
  try { value = JSON.parse(text); } catch { return null; }
  if (!value || typeof value !== 'object') return null;
  const entries: ParsedPayloadEntry[] = [];
  let totalBytes = 0;
  const visit = (current: unknown, path: string, depth: number): boolean => {
    if (depth > 8 || !path || path.length > MAX_FIELD_NAME_LENGTH) return false;
    if (current === null || ['string', 'number', 'boolean'].includes(typeof current)) {
      const serialized = JSON.stringify(current);
      const size = Buffer.byteLength(serialized, 'utf8');
      totalBytes += size;
      if (size > MAX_FIELD_VALUE_BYTES || totalBytes > 8_000_000 || entries.length >= MAX_SUBMISSION_ENTRIES) return false;
      entries.push({ name: path, kind: 'text', value: serialized });
      return true;
    }
    if (Array.isArray(current)) {
      if (current.length > MAX_SUBMISSION_ENTRIES) return false;
      return current.every((item, index) => visit(item, path + '[' + index + ']', depth + 1));
    }
    if (typeof current === 'object') {
      const record = current as Record<string, unknown>;
      const keys = Object.keys(record).toSorted();
      if (!keys.length || keys.length > MAX_SUBMISSION_ENTRIES) return false;
      return keys.every((key) =>
        key.length > 0 && key.length <= MAX_FIELD_NAME_LENGTH &&
        !['__proto__', 'prototype', 'constructor'].includes(key) &&
        visit(record[key], path ? path + '.' + key : key, depth + 1)
      );
    }
    return false;
  };
  if (!visit(value, 'payload', 0) || !entries.length) return null;
  return entries;
}

function parseUrlEncoded(body: Buffer): ParsedPayloadEntry[] | null {
  if (body.length > MAX_SUBMISSION_BODY_BYTES) return null;
  const text = body.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(body)) return null;
  const params = new URLSearchParams(text);
  const entries: ParsedPayloadEntry[] = [];
  for (const [name, value] of params.entries()) {
    if (!name || name.length > MAX_FIELD_NAME_LENGTH || Buffer.byteLength(value, 'utf8') > MAX_FIELD_VALUE_BYTES) return null;
    entries.push({ name, kind: 'text', value });
    if (entries.length > MAX_SUBMISSION_ENTRIES) return null;
  }
  return entries;
}

function fingerprintParsedEntries(entries: readonly ParsedPayloadEntry[], secret: Buffer): SubmissionPayloadEntry[] {
  return entries.map((entry) => entry.kind === 'file'
    ? {
        name: entry.name,
        kind: 'file',
        fingerprint: hmac(secret, createHash('sha256').update(entry.bytes).digest('hex')),
        filename: entry.filename,
        sizeBytes: entry.sizeBytes,
        contentType: entry.contentType
      }
    : {
        name: entry.name,
        kind: 'text',
        fingerprint: hmac(secret, entry.value)
      });
}

export function isLikelyFinalApplicationApiPath(value: string, platformId?: ApplicationAdapterId): boolean {
  if (platformId) return isApplicationAdapterApiSubmissionPath(platformId, value);
  let path = '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
    path = url.pathname.toLowerCase();
  } catch {
    return false;
  }
  if (/\/(?:uploads?|attachments?|files?|documents?|resumes?|storage|autosave|drafts?|profiles?|analytics|telemetry|tracking|events?)(?:\/|$)/i.test(path)) return false;
  return /(?:^|\/)(?:apply|applications?|submit|submission|candidacy|candidates?)(?:\/|$)/i.test(path);
}

export function createSubmissionPayloadSnapshotFromRequest(
  request: SubmissionPayloadRequest,
  secretHex: string,
  platformId?: ApplicationAdapterId
): SubmissionPayloadSnapshot | null {
  if (!/^[a-f0-9]{64}$/i.test(secretHex) || request.method.toUpperCase() !== 'POST' ||
      request.body.length > MAX_SUBMISSION_BODY_BYTES) return null;
  const mediaType = normalizedContentType(request.contentType);
  const parsed = mediaType === 'application/json'
    ? parseJsonPayload(request.body)
    : mediaType === 'application/x-www-form-urlencoded'
      ? parseUrlEncoded(request.body)
      : mediaType === 'multipart/form-data'
        ? parseMultipart(request.body, request.contentType)
        : null;
  if (!parsed || !parsed.length || parsed.length > MAX_SUBMISSION_ENTRIES) return null;
  let action: URL;
  try { action = new URL(request.url); } catch { return null; }
  if (action.protocol !== 'https:' || action.username || action.password || action.port ||
      !isLikelyFinalApplicationApiPath(action.href, platformId)) return null;
  const snapshot = {
    action: action.href,
    method: 'POST' as const,
    enctype: mediaType as SubmissionPayloadSnapshot['enctype'],
    entries: fingerprintParsedEntries(parsed, Buffer.from(secretHex, 'hex')),
    rawBodyFingerprint: hmac(Buffer.from(secretHex, 'hex'), request.body)
  };
  return { ...snapshot, fingerprint: createSubmissionPayloadFingerprint(snapshot) };
}

function rejectSubmissionPayload(reason: string): SubmissionPayloadComparison {
  return { matched: false, reason };
}

export function compareSubmissionPayloadRequest(
  request: SubmissionPayloadRequest,
  expected: SubmissionPayloadSnapshot,
  secretHex: string,
  platformId?: ApplicationAdapterId
): SubmissionPayloadComparison {
  if (!/^[a-f0-9]{64}$/i.test(secretHex)) return rejectSubmissionPayload('The submission payload verification key is invalid.');
  if (!expected || expected.method !== 'POST' || !expected.entries.length || expected.entries.length > MAX_SUBMISSION_ENTRIES ||
      expected.fingerprint !== createSubmissionPayloadFingerprint(expected)) {
    return rejectSubmissionPayload('The reviewed form payload snapshot is incomplete or invalid.');
  }
  if (request.body.length > MAX_SUBMISSION_BODY_BYTES) return rejectSubmissionPayload('The outgoing application payload exceeds the verification limit.');
  if (request.method.toUpperCase() !== expected.method) return rejectSubmissionPayload('The outgoing request method differs from the reviewed form.');
  let actualUrl: URL;
  let expectedUrl: URL;
  try {
    actualUrl = new URL(request.url);
    expectedUrl = new URL(expected.action);
  } catch {
    return rejectSubmissionPayload('The outgoing application request URL is invalid.');
  }
  if (actualUrl.href !== expectedUrl.href) return rejectSubmissionPayload('The outgoing request destination differs from the reviewed form action.');
  const mediaType = normalizedContentType(request.contentType);
  if (mediaType !== expected.enctype) return rejectSubmissionPayload('The outgoing request encoding differs from the reviewed form.');
  if (expected.rawBodyFingerprint &&
      (!isLikelyFinalApplicationApiPath(actualUrl.href, platformId) ||
       hmac(Buffer.from(secretHex, 'hex'), request.body) !== expected.rawBodyFingerprint)) {
    return rejectSubmissionPayload('The outgoing API request body bytes differ from the blocked and reviewed payload.');
  }
  const parsed = mediaType === 'multipart/form-data'
    ? parseMultipart(request.body, request.contentType)
    : mediaType === 'application/x-www-form-urlencoded'
      ? parseUrlEncoded(request.body)
      : mediaType === 'application/json'
        ? parseJsonPayload(request.body)
        : null;
  if (!parsed) return rejectSubmissionPayload('The outgoing request body uses an unsupported or malformed encoding.');
  if (parsed.length !== expected.entries.length) return rejectSubmissionPayload('The outgoing request contains a different set of form fields.');
  const secret = Buffer.from(secretHex, 'hex');
  const actualEntries = canonicalEntries(fingerprintParsedEntries(parsed, secret));
  const expectedEntries = canonicalEntries(expected.entries);
  if (actualEntries.some((entry, index) => entry !== expectedEntries[index])) {
    return rejectSubmissionPayload('The outgoing request fields or attachment bytes differ from the reviewed form.');
  }
  return { matched: true, reason: null };
}
