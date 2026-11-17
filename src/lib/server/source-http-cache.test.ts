import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { recordSourceHttpHostResponse, waitForSourceHttpHost } from './source-http-cache.js';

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
