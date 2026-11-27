import { EventEmitter } from 'node:events';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addSource } from './jobs.js';
import { getSourceAccessPolicy, saveSourceAccessPolicy } from './source-access.js';
import { collectPublicPageJobs, verifyDiscoveredEmployerPage } from './public-pages.js';

interface MockHttpsRequest extends EventEmitter {
  setTimeout: (milliseconds: number, listener?: () => void) => void;
  end: (body?: string) => void;
  destroy: (error?: Error) => void;
}

const mockHttpsRequest = vi.hoisted(() => vi.fn<
  (input: string | URL, options: unknown, callback: (response: unknown) => void) => MockHttpsRequest
>());
vi.mock('node:https', () => ({ request: mockHttpsRequest }));
vi.mock('node:dns/promises', () => ({
  lookup: vi.fn<(...args: unknown[]) => Promise<Array<{ address: string; family: number }>>>(async () => [{ address: '93.184.216.34', family: 4 }])
}));
vi.mock('./source-http-cache.js', () => ({
  recordSourceHttpHostResponse: vi.fn<(...args: unknown[]) => void>(),
  waitForSourceHttpHost: vi.fn<(...args: unknown[]) => Promise<void>>(async () => {})
}));

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function responseFor(value: URL): { contentType: string; body: string } {
  const jobUrl = value.origin + '/jobs/customer-support-1';
  if (value.hostname === 'verify.fixture-example.com' && value.pathname === '/robots.txt') {
    return { contentType: 'text/plain', body: 'User-agent: *\nAllow: /\n' };
  }
  if (value.hostname === 'verify.fixture-example.com' && value.pathname === '/posting/42') {
    const posting = '<script type="application/ld+json">' + JSON.stringify({
      '@type': 'JobPosting',
      title: 'Store Associate',
      hiringOrganization: { '@type': 'Organization', name: 'RetailCo' },
      url: value.toString()
    }) + '</script>';
    return {
      contentType: 'text/html',
      body: '<html><head><meta property="og:site_name" content="RetailCo"><title>RetailCo Jobs</title>' +
        '<link rel="canonical" href="/careers"></head><body>' + posting +
        '<a href="/careers">Careers</a><iframe src="https://retailco.bamboohr.com/careers/list"></iframe></body></html>'
    };
  }
  if (value.hostname === 'verify.fixture-example.com' && value.pathname === '/careers') {
    const posting = '<script type="application/ld+json">' + JSON.stringify({
      '@type': 'JobPosting',
      title: 'Store Associate',
      hiringOrganization: { '@type': 'Organization', name: 'RetailCo' },
      url: value.origin + '/jobs/1'
    }) + '</script>';
    return { contentType: 'text/html', body: '<html><head>' + posting + '</head><body>Current vacancies</body></html>' };
  }
  if (value.pathname === '/robots.txt') {
    return { contentType: 'text/plain', body: 'User-agent: *\nAllow: /\nSitemap: ' + value.origin + '/sitemap.xml' };
  }
  if (value.pathname === '/sitemap.xml') {
    return { contentType: 'application/xml', body: '<urlset><url><loc>' + jobUrl + '</loc></url></urlset>' };
  }
  if (value.pathname === '/careers') {
    return { contentType: 'text/html', body: '<html><body><a href="/jobs/customer-support-1">Customer Support Associate</a></body></html>' };
  }
  if (value.pathname === '/jobs/customer-support-1') {
    const posting = '<script type="application/ld+json">' + JSON.stringify({
      '@type': 'JobPosting',
      identifier: { value: 'checkpoint-job-1' },
      title: 'Customer Support Associate',
      hiringOrganization: { name: 'Checkpoint Retail' },
      jobLocation: { address: { addressLocality: 'Bloomington', addressRegion: 'MN', addressCountry: 'US' } },
      employmentType: 'FULL_TIME',
      description: 'Assist customers, resolve service issues, document requests, maintain accurate records, and coordinate daily store support operations.',
      url: jobUrl
    }) + '</script>';
    return { contentType: 'text/html', body: '<html><head>' + posting + '</head></html>' };
  }
  return { contentType: 'text/html', body: '<html><body>Careers</body></html>' };
}

function configureHttpsResponses(): void {
  mockHttpsRequest.mockImplementation((input: string | URL, _options: unknown, callback: (response: unknown) => void) => {
    const url = new URL(String(input));
    const request = new EventEmitter() as EventEmitter & {
      setTimeout: (milliseconds: number, listener?: () => void) => void;
      end: (body?: string) => void;
      destroy: (error?: Error) => void;
    };
    request.setTimeout = () => {};
    request.destroy = (error?: Error) => {
      if (error) request.emit('error', error);
      request.emit('close');
    };
    request.end = () => {
      const payload = responseFor(url);
      const response = new EventEmitter() as EventEmitter & {
        statusCode: number;
        headers: Record<string, string>;
        destroy: (error?: Error) => void;
      };
      response.statusCode = 200;
      response.headers = { 'content-type': payload.contentType };
      response.destroy = (error?: Error) => {
        if (error) response.emit('error', error);
      };
      callback(response);
      queueMicrotask(() => {
        response.emit('data', Buffer.from(payload.body));
        response.emit('end');
        request.emit('close');
      });
    };
    return request;
  });
}

function createApprovedSource(name: string) {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const host = slug + '.checkpoint-example.com';
  const rootUrl = 'https://' + host + '/careers';
  const sitemapUrl = 'https://' + host + '/sitemap.xml';
  const jobUrl = 'https://' + host + '/jobs/customer-support-1';
  const addedSource = addSource({ kind: 'public_page', displayName: name, identifier: rootUrl, enabled: true });
  const source = { ...addedSource, kind: 'public_page' as const, displayName: name, identifier: rootUrl, enabled: true };
  const policy = getSourceAccessPolicy(source.id);
  if (!policy) throw new Error('The public-page source policy was not initialized.');
  const evidenceUrl = 'https://example.com/test-source-permission';
  saveSourceAccessPolicy(source.id, {
    status: 'approved',
    evidenceUrl,
    termsUrl: null,
    attributionText: 'Checkpoint test fixture only.',
    retentionDays: 30,
    requestsPerMinute: 30,
    maxPages: 20,
    reviewNotes: 'Local fault-injection fixture.',
    capabilities: policy.capabilities.map((item) => ({
      capability: item.capability,
      allowed: true,
      permissionBasis: 'written_authorization',
      evidenceUrl
    }))
  });
  return { source, host, rootUrl, sitemapUrl, jobUrl };
}

function resetSourceRequestWindow(sourceId: string): void {
  getDatabase().sqlite.prepare('DELETE FROM source_request_events WHERE source_configuration_id = ?').run(sourceId);
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-public-page-checkpoints-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

beforeEach(() => {
  mockHttpsRequest.mockReset();
  configureHttpsResponses();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('public-page interruption recovery', () => {
  it('recovers when collection is interrupted immediately after a sitemap response', async () => {
    const { source, sitemapUrl } = createApprovedSource('Sitemap Interruption Fixture');
    const client = getDatabase().sqlite;
    await expect(collectPublicPageJobs(source, undefined, {
      afterSitemapResponse: () => { throw new Error('simulated process interruption after sitemap fetch'); }
    })).rejects.toThrow('simulated process interruption');
    const interrupted = client.prepare('SELECT cursor_json AS cursorJson FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { cursorJson: string };
    const cursor = JSON.parse(interrupted.cursorJson) as { phase: string; pendingSitemaps: string[] };
    expect(cursor.phase).toBe('crawling');
    expect(cursor.pendingSitemaps).toContain(sitemapUrl);

    resetSourceRequestWindow(source.id);
    const resumed = await collectPublicPageJobs(source);
    expect(resumed.jobs.map((job) => job.sourceJobId)).toContain('checkpoint-job-1');
    const ready = client.prepare('SELECT cursor_json AS cursorJson FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { cursorJson: string };
    expect(JSON.parse(ready.cursorJson).phase).toBe('ready');
    expect(client.prepare('SELECT COUNT(*) AS count FROM source_crawl_checkpoint_jobs WHERE source_configuration_id = ?')
      .get(source.id)).toEqual({ count: 1 });
  });

  it('re-fetches the current page when interrupted after the response but before checkpoint commit', async () => {
    const { source, jobUrl } = createApprovedSource('Page Interruption Fixture');
    const client = getDatabase().sqlite;
    await expect(collectPublicPageJobs(source, undefined, {
      afterPageResponse: () => { throw new Error('simulated process interruption after page fetch'); }
    })).rejects.toThrow('simulated process interruption');
    const interrupted = client.prepare('SELECT cursor_json AS cursorJson FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { cursorJson: string };
    const cursor = JSON.parse(interrupted.cursorJson) as { phase: string; pending: string[] };
    expect(cursor.phase).toBe('crawling');
    expect(cursor.pending).toContain(jobUrl);
    expect(client.prepare('SELECT COUNT(*) AS count FROM source_crawl_checkpoint_jobs WHERE source_configuration_id = ?')
      .get(source.id)).toEqual({ count: 0 });

    resetSourceRequestWindow(source.id);
    const resumed = await collectPublicPageJobs(source);
    expect(resumed.jobs.map((job) => job.sourceJobId)).toContain('checkpoint-job-1');
  });

  it('prevents a stale concurrent collector from overwriting a newer cursor', async () => {
    const { source, host, sitemapUrl, jobUrl } = createApprovedSource('Concurrent Checkpoint Fixture');
    const client = getDatabase().sqlite;
    const newerCursor = JSON.stringify({
      version: 2,
      phase: 'crawling',
      host,
      pending: [jobUrl + '?cursor=newer'],
      careerPages: [],
      pendingSitemaps: [],
      visitedSitemaps: [sitemapUrl],
      updatedAt: new Date().toISOString()
    });
    await expect(collectPublicPageJobs(source, undefined, {
      afterPageResponse: () => {
        client.prepare('UPDATE source_crawl_state SET cursor_json = ? WHERE source_configuration_id = ?')
          .run(newerCursor, source.id);
      }
    })).rejects.toThrow('refusing to overwrite another worker');
    const stored = client.prepare('SELECT cursor_json AS cursorJson FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { cursorJson: string };
    expect(stored.cursorJson).toBe(newerCursor);
    expect(client.prepare('SELECT COUNT(*) AS count FROM source_crawl_checkpoint_jobs WHERE source_configuration_id = ?')
      .get(source.id)).toEqual({ count: 0 });
  });
  it('allows only one of two concurrent collectors to commit the same checkpoint cursor', async () => {
    const { source } = createApprovedSource('Concurrent Worker Fixture');
    await expect(collectPublicPageJobs(source, undefined, {
      afterPageResponse: () => { throw new Error('prepare persisted page cursor'); }
    })).rejects.toThrow('prepare persisted page cursor');

    resetSourceRequestWindow(source.id);
    let release!: () => void;
    let arrivals = 0;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    const createBarrierHook = () => async () => {
      arrivals++;
      if (arrivals === 2) release();
      await barrier;
    };
    const outcomes = await Promise.allSettled([
      collectPublicPageJobs(source, undefined, { afterCursorRead: createBarrierHook() }),
      collectPublicPageJobs(source, undefined, { afterCursorRead: createBarrierHook() })
    ]);
    expect(arrivals).toBe(2);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const rejected = outcomes.find((outcome) => outcome.status === 'rejected');
    expect(rejected).toMatchObject({ status: 'rejected' });
    expect(rejected?.status === 'rejected' ? String(rejected.reason) : '')
      .toContain('refusing to overwrite another worker');
    const client = getDatabase().sqlite;
    expect(client.prepare('SELECT COUNT(*) AS count FROM source_crawl_checkpoint_jobs WHERE source_configuration_id = ?')
      .get(source.id)).toEqual({ count: 1 });
    const stored = client.prepare('SELECT cursor_json AS cursorJson FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { cursorJson: string };
    expect(JSON.parse(stored.cursorJson).phase).toBe('ready');
  }, 15000);

  it('enriches a discovered employer page and counts its structured public vacancies', async () => {
    const result = await verifyDiscoveredEmployerPage(
      'https://verify.fixture-example.com/posting/42',
      'verify.fixture-example.com'
    );
    expect(result).toEqual({
      companyName: 'RetailCo',
      nameSource: 'job_posting',
      canonicalCareersUrl: 'https://verify.fixture-example.com/careers',
      detectedBoard: {
        kind: 'bamboohr',
        identifier: 'https://retailco.bamboohr.com/careers/list',
        occurrences: 1
      },
      openJobs: 1
    });
  });

});
