import { createHash } from 'node:crypto';
import { getDatabase } from './db/index.js';

interface CachedResponse {
  etag: string | null;
  lastModified: string | null;
  body: string;
}

interface CacheOptions {
  method?: string;
  body?: string | null;
  errorLabel?: 'source' | 'provider';
  headers?: Record<string, string>;
  maxResponseBytes?: number;
}

const MAX_CACHE_BODY_BYTES = 1024 * 1024;
const MAX_CACHE_ROWS = 100;
const CACHE_RETENTION_DAYS = 30;

function cacheKey(url: string, method: string, body: string | null, headers: Headers): string {
  const requestHeaders = [...headers.entries()].sort(([left], [right]) => left.localeCompare(right));
  return createHash('sha256').update(JSON.stringify([method, url, body, requestHeaders])).digest('hex');
}

function readCachedResponse(key: string): CachedResponse | null {
  return getDatabase().sqlite.prepare(
    'SELECT etag, last_modified AS lastModified, response_body AS body FROM source_http_cache WHERE cache_key = ?'
  ).get(key) as CachedResponse | null;
}

function saveCachedResponse(key: string, body: string, etag: string | null, lastModified: string | null): void {
  if (!etag && !lastModified || Buffer.byteLength(body, 'utf8') > MAX_CACHE_BODY_BYTES) return;
  const now = new Date().toISOString();
  const client = getDatabase().sqlite;
  client.prepare(`
    INSERT INTO source_http_cache (cache_key, etag, last_modified, response_body, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      etag = excluded.etag,
      last_modified = excluded.last_modified,
      response_body = excluded.response_body,
      updated_at = excluded.updated_at
  `).run(key, etag, lastModified, body, now);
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
  if (cached?.etag) headers.set('If-None-Match', cached.etag);
  if (cached?.lastModified) headers.set('If-Modified-Since', cached.lastModified);

  const response = await fetch(input, {
    method,
    ...(options.body ? { body: options.body } : {}),
    headers,
    signal: AbortSignal.timeout(15000),
    redirect: 'error'
  });

  if (response.status === 304) {
    if (!cached) throw new Error('Provider returned HTTP 304 without a cached response.');
    getDatabase().sqlite.prepare('UPDATE source_http_cache SET etag = COALESCE(?, etag), last_modified = COALESCE(?, last_modified), updated_at = ? WHERE cache_key = ?')
      .run(response.headers.get('etag'), response.headers.get('last-modified'), new Date().toISOString(), key);
    try { return JSON.parse(cached.body) as unknown; }
    catch { throw new Error('Cached provider response contained invalid JSON.'); }
  }

  const label = options.errorLabel === 'source' ? 'Source' : 'Job provider';
  if (!response.ok) throw new Error(label + ' returned HTTP ' + response.status + '.');
  let body: string;
  try {
    body = await readResponseBody(response, options.maxResponseBytes ?? 5 * 1024 * 1024);
  } catch (error) {
    if (error instanceof Error && error.message.includes('size limit')) {
      throw new Error(label + ' response exceeded the size limit.');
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
      response.headers.get('last-modified')
    );
  }
  return payload;
}
