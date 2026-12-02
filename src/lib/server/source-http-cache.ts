// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { createHash } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { fetchPinnedPublic } from './secure-public-fetch.js';

interface CachedResponse {
  etag: string | null;
  lastModified: string | null;
  body: string;
  contentType: string | null;
  updatedAt: string;
}

interface CacheOptions {
  method?: string;
  body?: string | null;
  errorLabel?: 'source' | 'provider';
  headers?: Record<string, string>;
  maxResponseBytes?: number;
  maxAgeMs?: number;
}

const MAX_CACHE_BODY_BYTES = 1024 * 1024;
const MAX_CACHE_ROWS = 100;
const CACHE_RETENTION_DAYS = 30;

function cacheKey(url: string, method: string, body: string | null, headers: Headers): string {
  const requestHeaders = [...headers.entries()].toSorted(([left], [right]) => left.localeCompare(right));
  return createHash('sha256').update(JSON.stringify([method, url, body, requestHeaders])).digest('hex');
}

function readCachedResponse(key: string): CachedResponse | null {
  return getDatabase().sqlite.prepare(
    'SELECT etag, last_modified AS lastModified, response_body AS body, content_type AS contentType, updated_at AS updatedAt FROM source_http_cache WHERE cache_key = ?'
  ).get(key) as CachedResponse | null;
}

function saveCachedResponse(key: string, body: string, etag: string | null, lastModified: string | null, contentType: string | null, cacheWithoutValidators = false): void {
  if ((!etag && !lastModified && !cacheWithoutValidators) || Buffer.byteLength(body, 'utf8') > MAX_CACHE_BODY_BYTES) return;
  const now = new Date().toISOString();
  const client = getDatabase().sqlite;
  client.prepare(`
    INSERT INTO source_http_cache (cache_key, etag, last_modified, response_body, content_type, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      etag = excluded.etag,
      last_modified = excluded.last_modified,
      response_body = excluded.response_body,
      content_type = excluded.content_type,
      updated_at = excluded.updated_at
  `).run(key, etag, lastModified, body, contentType, now);
  client.prepare('DELETE FROM source_http_cache WHERE updated_at < ?').run(
    new Date(Date.now() - CACHE_RETENTION_DAYS * 86400000).toISOString()
  );
  client.prepare(`
    DELETE FROM source_http_cache
    WHERE cache_key NOT IN (
      SELECT cache_key FROM source_http_cache ORDER BY updated_at DESC LIMIT ?
    )
  `).run(MAX_CACHE_ROWS);
}

async function readResponseBody(response: Response, limit: number): Promise<string> {
  if (!response.body) throw new Error('Provider returned an empty response.');
  if (Number(response.headers.get('content-length') ?? 0) > limit) throw new Error('Provider response exceeded the size limit.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      throw new Error('Provider response exceeded the size limit.');
    }
    body += decoder.decode(chunk.value, { stream: true });
  }
  return body + decoder.decode();
}


function hostMinimumGapMs(): number {
  if (process.env.NODE_ENV === 'test' && process.env.MAXER_SOURCE_HTTP_MIN_GAP_MS === undefined) return 0;
  const configured = Number(process.env.MAXER_SOURCE_HTTP_MIN_GAP_MS);
  return Number.isFinite(configured) && configured > 0
    ? Math.max(100, Math.min(10000, Math.round(configured)))
    : 1500;
}

function reserveHostRequestSlot(host: string, nowMs = Date.now()): number {
  const client = getDatabase().sqlite;
  const now = new Date(nowMs).toISOString();
  const gap = hostMinimumGapMs();
  return client.transaction(() => {
    const row = client.prepare(
      'SELECT next_request_at AS nextRequestAt, cooldown_until AS cooldownUntil FROM source_http_host_limits WHERE host = ?'
    ).get(host) as { nextRequestAt: string | null; cooldownUntil: string | null } | undefined;
    const nextAt = Math.max(
      nowMs,
      row?.nextRequestAt ? Date.parse(row.nextRequestAt) || nowMs : nowMs,
      row?.cooldownUntil ? Date.parse(row.cooldownUntil) || nowMs : nowMs
    );
    const nextRequestAt = new Date(nextAt + gap).toISOString();
    client.prepare(`
      INSERT INTO source_http_host_limits (host, next_request_at, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(host) DO UPDATE SET next_request_at = excluded.next_request_at, updated_at = excluded.updated_at
    `).run(host, nextRequestAt, now);
    return Math.max(0, nextAt - nowMs);
  }).immediate();
}

async function waitForHostSlot(host: string): Promise<void> {
  const waitMs = reserveHostRequestSlot(host);
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
}

function recordHostThrottle(host: string, retryAfter: string | null): void {
  const client = getDatabase().sqlite;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const row = client.prepare(
    'SELECT throttle_streak AS throttleStreak FROM source_http_host_limits WHERE host = ?'
  ).get(host) as { throttleStreak: number } | undefined;
  const streak = Math.min(10, (row?.throttleStreak ?? 0) + 1);
  const retrySeconds = retryAfter ? Number(retryAfter) : NaN;
  const retryDate = retryAfter && !Number.isFinite(retrySeconds) ? Date.parse(retryAfter) : NaN;
  const requestedDelay = Number.isFinite(retrySeconds) && retrySeconds >= 0
    ? retrySeconds * 1000
    : Number.isFinite(retryDate) ? retryDate - nowMs : 0;
  const backoff = Math.max(15000, Math.min(900000, 15000 * (2 ** Math.min(streak - 1, 6))));
  const cooldownUntil = new Date(nowMs + Math.max(backoff, Math.min(900000, requestedDelay))).toISOString();
  client.prepare(`
    INSERT INTO source_http_host_limits (host, next_request_at, cooldown_until, throttle_streak, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(host) DO UPDATE SET
      next_request_at = excluded.next_request_at,
      cooldown_until = excluded.cooldown_until,
      throttle_streak = excluded.throttle_streak,
      updated_at = excluded.updated_at
  `).run(host, cooldownUntil, cooldownUntil, streak, now);
}

function clearHostThrottle(host: string): void {
  getDatabase().sqlite.prepare(
    'UPDATE source_http_host_limits SET throttle_streak = 0, cooldown_until = NULL, updated_at = ? WHERE host = ?'
  ).run(new Date().toISOString(), host);
}

async function sendCachedRequest(
  input: string | URL,
  method: string,
  body: string | null,
  headers: Headers
): Promise<Response> {
  const host = new URL(String(input)).hostname.toLowerCase();
  await waitForHostSlot(host);
  const response = await fetchPinnedPublic(input, {
    method,
    ...(body ? { body } : {}),
    headers,
    signal: AbortSignal.timeout(15000),
    redirect: 'error'
  });

  if (response.status === 429 || response.status === 503) {
    recordHostThrottle(host, response.headers.get('retry-after'));
  } else if (response.ok || response.status === 304) {
    clearHostThrottle(host);
  }
  return response;
}

function refreshCachedResponseMetadata(key: string, response: Response): void {
  getDatabase().sqlite.prepare(
    'UPDATE source_http_cache SET etag = COALESCE(?, etag), last_modified = COALESCE(?, last_modified), content_type = COALESCE(?, content_type), updated_at = ? WHERE cache_key = ?'
  ).run(response.headers.get('etag'), response.headers.get('last-modified'),
    response.headers.get('content-type'), new Date().toISOString(), key);
}

async function sendCachedRequestWithValidators(
  input: string | URL,
  method: string,
  body: string | null,
  headers: Headers,
  key: string,
  cached: CachedResponse | null
): Promise<{ response: Response; notModified: CachedResponse | null }> {
  if (cached?.etag) headers.set('If-None-Match', cached.etag);
  if (cached?.lastModified) headers.set('If-Modified-Since', cached.lastModified);
  const response = await sendCachedRequest(input, method, body, headers);
  if (response.status !== 304) return { response, notModified: null };
  if (!cached) throw new Error('Provider returned HTTP 304 without a cached response.');
  refreshCachedResponseMetadata(key, response);
  return { response, notModified: cached };
}

export async function fetchJsonWithCache(
  input: string | URL,
  options: CacheOptions = {}
): Promise<unknown> {
  const url = String(input);
  const method = (options.method ?? 'GET').toUpperCase();
  const useValidators = method === 'GET';
  const headers = new Headers({
    accept: 'application/json',
    'user-agent': 'Maxer/0.1 (local-first job search)',
    ...options.headers
  });
  const key = cacheKey(url, method, options.body ?? null, headers);
  const cached = useValidators ? readCachedResponse(key) : null;
  const maxAgeMs = typeof options.maxAgeMs === 'number' && Number.isFinite(options.maxAgeMs)
    ? Math.max(0, Math.min(86400000, Math.floor(options.maxAgeMs)))
    : 0;
  if (cached && maxAgeMs > 0) {
    const cacheAge = Date.now() - Date.parse(cached.updatedAt);
    if (Number.isFinite(cacheAge) && cacheAge >= 0 && cacheAge < maxAgeMs) {
      try { return JSON.parse(cached.body) as unknown; }
      catch { throw new Error('Cached provider response contained invalid JSON.'); }
    }
  }
  const { response, notModified } = await sendCachedRequestWithValidators(
    input, method, options.body ?? null, headers, key, cached
  );

  if (notModified) {
    try { return JSON.parse(notModified.body) as unknown; }
    catch { throw new Error('Cached provider response contained invalid JSON.'); }
  }

  const label = options.errorLabel === 'source' ? 'Source' : 'Job provider';
  if (!response.ok) throw new Error(label + ' returned HTTP ' + response.status + '.');
  let body: string;
  try {
    body = await readResponseBody(response, options.maxResponseBytes ?? 5 * 1024 * 1024);
  } catch (error) {
    if (error instanceof Error && error.message.includes('size limit')) {
      throw new Error(label + ' response exceeded the size limit.', { cause: error });
    }
    throw error;
  }
  let payload: unknown;
  try { payload = JSON.parse(body) as unknown; }
  catch { throw new Error(label + ' returned invalid JSON.'); }

  if (useValidators) {
    saveCachedResponse(
      key,
      body,
      response.headers.get('etag'),
      response.headers.get('last-modified'),
      response.headers.get('content-type'),
      maxAgeMs > 0
    );
  }
  return payload;
}



export async function fetchTextWithCache(
  input: string | URL,
  options: CacheOptions = {}
): Promise<{ body: string; contentType: string | null }> {
  const url = String(input);
  const method = (options.method ?? 'GET').toUpperCase();
  const useValidators = method === 'GET';
  const headers = new Headers({
    accept: '*/*',
    'user-agent': 'Maxer/0.1 (local-first job search)',
    ...options.headers
  });
  const key = cacheKey(url, method, options.body ?? null, headers);
  const cached = useValidators ? readCachedResponse(key) : null;
  const { response, notModified } = await sendCachedRequestWithValidators(
    input, method, options.body ?? null, headers, key, cached
  );
  if (notModified) return { body: notModified.body, contentType: notModified.contentType };
  const label = options.errorLabel === 'source' ? 'Source' : 'Job provider';
  if (!response.ok) throw new Error(label + ' returned HTTP ' + response.status + '.');
  const body = await readResponseBody(response, options.maxResponseBytes ?? 5 * 1024 * 1024);
  const contentType = response.headers.get('content-type');
  if (useValidators) saveCachedResponse(key, body, response.headers.get('etag'), response.headers.get('last-modified'), contentType);
  return { body, contentType };
}

export async function waitForSourceHttpHost(host: string): Promise<void> {
  await waitForHostSlot(host.toLowerCase());
}

export function recordSourceHttpHostResponse(host: string, status: number, retryAfter: string | null = null): void {
  const normalizedHost = host.toLowerCase();
  if (status === 429 || status === 503) {
    recordHostThrottle(normalizedHost, retryAfter);
  } else if (status >= 200 && status < 300) {
    clearHostThrottle(normalizedHost);
  }
}
