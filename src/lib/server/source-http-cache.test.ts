import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { fetchJsonWithCache, recordSourceHttpHostResponse, waitForSourceHttpHost } from './source-http-cache.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalMinimumGap = process.env.MAXER_SOURCE_HTTP_MIN_GAP_MS;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-source-http-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalMinimumGap === undefined) delete process.env.MAXER_SOURCE_HTTP_MIN_GAP_MS;
  else process.env.MAXER_SOURCE_HTTP_MIN_GAP_MS = originalMinimumGap;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('shared source HTTP host limits', () => {
  it('records provider throttles globally by hostname and clears them after success', () => {
    const client = getDatabase().sqlite;
    recordSourceHttpHostResponse('API.Example.com', 429, '60');
    const throttled = client.prepare(
      'SELECT throttle_streak AS streak, cooldown_until AS cooldownUntil FROM source_http_host_limits WHERE host = ?'
    ).get('api.example.com') as { streak: number; cooldownUntil: string | null };
    expect(throttled.streak).toBe(1);
    expect(Date.parse(throttled.cooldownUntil ?? '')).toBeGreaterThan(Date.now());

    recordSourceHttpHostResponse('api.example.com', 200);
    const recovered = client.prepare(
      'SELECT throttle_streak AS streak, cooldown_until AS cooldownUntil FROM source_http_host_limits WHERE host = ?'
    ).get('api.example.com') as { streak: number; cooldownUntil: string | null };
    expect(recovered.streak).toBe(0);
    expect(recovered.cooldownUntil).toBeNull();
  });

  it('shares the same persisted host slot between callers', async () => {
    const client = getDatabase().sqlite;
    process.env.MAXER_SOURCE_HTTP_MIN_GAP_MS = '100';
    await waitForSourceHttpHost('shared.example.com');
    const first = client.prepare(
      'SELECT next_request_at AS nextRequestAt FROM source_http_host_limits WHERE host = ?'
    ).get('shared.example.com') as { nextRequestAt: string };
    expect(Date.parse(first.nextRequestAt)).toBeGreaterThanOrEqual(Date.now() - 25);
    const secondStarted = Date.now();
    await waitForSourceHttpHost('shared.example.com');
    expect(Date.now() - secondStarted).toBeGreaterThanOrEqual(70);
  });
});

describe('conditional source HTTP ingestion', () => {
  it('uses ETag and Last-Modified validators and reuses the cached body on HTTP 304', async () => {
    const originalFetch = globalThis.fetch;
    const requests: Array<{ headers: Headers; url: string }> = [];
    let call = 0;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ headers: new Headers(init?.headers), url: String(input) });
      call += 1;
      if (call === 1) {
        return new Response(JSON.stringify({ jobs: [{ id: 'listing-1' }] }), {
          status: 200,
          headers: {
            'content-type': 'application/json',
            etag: '"listing-v1"',
            'last-modified': 'Mon, 23 Nov 2026 12:00:00 GMT'
          }
        });
      }
      return new Response(null, { status: 304 });
    }) as typeof fetch;
    const url = 'https://conditional-' + crypto.randomUUID() + '.example/jobs.json';
    try {
      const first = await fetchJsonWithCache(url) as { jobs: Array<{ id: string }> };
      const second = await fetchJsonWithCache(url) as { jobs: Array<{ id: string }> };
      expect(first).toEqual({ jobs: [{ id: 'listing-1' }] });
      expect(second).toEqual(first);
      expect(requests).toHaveLength(2);
      expect(requests[1]?.headers.get('if-none-match')).toBe('"listing-v1"');
      expect(requests[1]?.headers.get('if-modified-since')).toBe('Mon, 23 Nov 2026 12:00:00 GMT');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe('conditional text feed ingestion', () => {
  it('reuses cached XML body and content type when a feed returns HTTP 304', async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response('<jobs/>', {
          status: 200,
          headers: { 'content-type': 'application/xml', etag: '"feed-v1"' }
        });
      }
      return new Response(null, { status: 304 });
    }) as typeof fetch;
    const url = 'https://feed-' + crypto.randomUUID() + '.example/jobs.xml';
    try {
      const { fetchTextWithCache } = await import('./source-http-cache.js');
      const first = await fetchTextWithCache(url);
      const second = await fetchTextWithCache(url);
      expect(first).toEqual({ body: '<jobs/>', contentType: 'application/xml' });
      expect(second).toEqual(first);
      expect(calls).toBe(2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
