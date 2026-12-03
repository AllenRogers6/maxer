import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { GET, POST } from './+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function request(method: string, ownerId: number | null, body?: unknown): never {
  return {
    locals: { ownerId },
    request: new Request('http://127.0.0.1/api/sources', {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-sources-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('source configuration API', () => {
  it('requires authentication', async () => {
    expect((await GET(request('GET', null))).status).toBe(401);
    expect((await POST(request('POST', null, {
      kind: 'detect_url',
      displayName: 'Retailer',
      url: 'https://boards.greenhouse.io/retailer/jobs/123'
    }))).status).toBe(401);
  });

  it('detects supported ATS URLs and registers the board disabled for review', async () => {
    const response = await POST(request('POST', 1, {
      kind: 'detect_url',
      displayName: 'URL Discovered Retailer',
      url: 'https://boards.greenhouse.io/url-discovered-retailer/jobs/123'
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      ok: true,
      kind: 'greenhouse',
      identifier: 'url-discovered-retailer',
      enabled: false
    });
    const source = getDatabase().sqlite.prepare(
      "SELECT enabled FROM source_configurations WHERE kind = 'greenhouse' AND identifier = 'url-discovered-retailer'"
    ).get() as { enabled: number };
    expect(source.enabled).toBe(0);
  });

  it('applies configured capability defaults to directly added trusted ATS boards', async () => {
    const response = await POST(request('POST', 1, {
      kind: 'greenhouse',
      displayName: 'Configured Retailer',
      identifier: 'configured-retailer'
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ ok: true, enabled: true });
  });

  it('accepts a Himalayas country feed source', async () => {
    const response = await POST(request('POST', 1, {
      kind: 'himalayas',
      displayName: 'Himalayas US Remote Jobs',
      identifier: 'us'
    }));
    expect(response.status).toBe(201);
    const source = getDatabase().sqlite.prepare(
      "SELECT kind, identifier, enabled FROM source_configurations WHERE kind = 'himalayas' AND identifier = 'US'"
    ).get();
    expect(source).toMatchObject({ kind: 'himalayas', identifier: 'US', enabled: 1 });
  });

  it('accepts the documented Remotive global remote-jobs feed', async () => {
    const response = await POST(request('POST', 1, {
      kind: 'remotive',
      displayName: 'Remotive Remote Jobs',
      identifier: 'global'
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ ok: true, enabled: true });
    expect(getDatabase().sqlite.prepare(
      "SELECT kind, identifier, enabled FROM source_configurations WHERE kind = 'remotive' AND identifier = ?"
    ).get('global')).toMatchObject({ kind: 'remotive', identifier: 'global', enabled: 1 });
  });

  it('rejects unsupported and non-HTTPS careers URLs', async () => {
    const unsupported = await POST(request('POST', 1, {
      kind: 'detect_url',
      displayName: 'Unsupported',
      url: 'https://careers.example.test/jobs/123'
    }));
    expect(unsupported.status).toBe(422);

    const insecure = await POST(request('POST', 1, {
      kind: 'detect_url',
      displayName: 'Insecure',
      url: 'http://jobs.lever.co/retailer/123'
    }));
    expect(insecure.status).toBe(422);
  });
});
