import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { addCustomFeed, recordCustomFeedCheck } from '#lib/server/custom-feeds.js';
import { GET } from './+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-custom-feed-history-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function event(ownerId: number | null, feedId: string, query = ''): never {
  return {
    locals: { ownerId },
    params: { id: feedId },
    url: new URL('http://127.0.0.1/api/custom-feeds/' + feedId + '/history' + query)
  } as never;
}

describe('custom feed health history API', () => {
  it('requires authentication', async () => {
    const response = await GET(event(null, 'missing'));
    expect(response.status).toBe(401);
  });

  it('validates feed existence, cursor and page size', async () => {
    expect((await GET(event(1, 'missing'))).status).toBe(404);

    const feed = addCustomFeed({
      displayName: 'History API Feed',
      feedUrl: 'https://feeds.example.net/history-api.xml',
      feedFormat: 'rss',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });

    expect((await GET(event(1, feed.id, '?before=0'))).status).toBe(400);
    expect((await GET(event(1, feed.id, '?limit=51'))).status).toBe(400);
  });

  it('returns paginated history in descending order', async () => {
    const feed = addCustomFeed({
      displayName: 'Paginated History API Feed',
      feedUrl: 'https://feeds.example.net/history-api-page.xml',
      feedFormat: 'rss',
      permissionBasis: 'terms_of_service',
      termsUrl: 'https://feeds.example.net/terms',
      accessConfirmed: true
    });
    for (let index = 0; index < 3; index += 1) {
      recordCustomFeedCheck(feed.id, {
        checkedAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
        durationMs: 50 + index,
        jobCount: index,
        detectedFormat: 'rss',
        error: index === 1 ? 'Upstream returned an error' : null
      });
    }

    const firstResponse = await GET(event(1, feed.id, '?limit=2'));
    const first = await firstResponse.json();
    expect(firstResponse.status).toBe(200);
    expect(first.events).toHaveLength(2);
    expect(first.events[0].id).toBeGreaterThan(first.events[1].id);
    expect(first.hasMore).toBe(true);

    const nextResponse = await GET(event(1, feed.id, '?limit=2&before=' + first.events[1].id));
    const next = await nextResponse.json();
    expect(nextResponse.status).toBe(200);
    expect(next.events).toHaveLength(1);
    expect(next.hasMore).toBe(false);
  });
});
