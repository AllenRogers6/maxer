import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { isFederatedJobTombstone } from './cluster-federation.js';
import { listLocalJobsForFederation, listJobs, saveFederatedJobMirror, searchJobs } from './jobs.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-federated-jobs-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('federated tombstone validation', () => {
  it('accepts only live, bounded tombstones from the authenticated peer origin', () => {
    const now = Date.now();
    const removedAt = new Date(now - 1000).toISOString();
    const tombstone = {
      originNodeId: 'node-peer',
      remoteJobId: 'remote-job-123',
      removedAt,
      expiresAt: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString()
    };
    expect(isFederatedJobTombstone(tombstone, 'node-peer')).toBe(true);
    expect(isFederatedJobTombstone(tombstone, 'node-other')).toBe(false);
    expect(isFederatedJobTombstone({ ...tombstone, extra: 'unexpected' }, 'node-peer')).toBe(false);
    expect(isFederatedJobTombstone({ ...tombstone, expiresAt: new Date(now - 1).toISOString() }, 'node-peer')).toBe(false);
    expect(isFederatedJobTombstone({
      ...tombstone,
      expiresAt: new Date(now + 31 * 24 * 60 * 60 * 1000).toISOString()
    }, 'node-peer')).toBe(false);
    expect(isFederatedJobTombstone({ ...tombstone, remoteJobId: '../private' }, 'node-peer')).toBe(false);
  });
});

describe('federated job mirrors', () => {
  it('deduplicates peer postings and exposes them to normal filtered search', () => {
    const now = new Date().toISOString();
    const posting = {
      id: 'remote-posting-1',
      title: 'Warehouse Operations Associate',
      employerName: 'North Star Distribution',
      locationText: 'Minneapolis, MN',
      employmentType: 'fulltime',
      workArrangement: 'onsite',
      payMinCents: 2200,
      payMaxCents: 2600,
      payPeriod: 'hour',
      currency: 'USD',
      descriptionText: 'Pick, pack, and ship customer orders in a distribution warehouse.',
      manualUrl: null,
      postedAt: now,
      status: 'active' as const,
      firstSeenAt: now,
      lastSeenAt: now,
      lastVerifiedAt: now,
      sourceUrl: 'https://jobs.example.com/warehouse-associate',
      applyUrl: 'https://jobs.example.com/warehouse-associate/apply',
      sourceNames: 'Greenhouse',
      isGovernment: false
    };

    const firstId = saveFederatedJobMirror(posting, 'source-node-a');
    const secondId = saveFederatedJobMirror({ ...posting, id: 'remote-posting-2' }, 'source-node-b');

    expect(firstId).toBeTruthy();
    expect(secondId).toBe(firstId);

    const client = getDatabase().sqlite;
    const postingCount = client.prepare('SELECT COUNT(*) AS count FROM job_postings').get() as { count: number };
    const mirrorCount = client.prepare('SELECT COUNT(*) AS count FROM federated_job_records').get() as { count: number };
    expect(postingCount.count).toBe(1);
    expect(mirrorCount.count).toBe(2);

    const visible = listJobs(10).find((job) => job.id === firstId);
    expect(visible?.sourceUrl).toBe(posting.sourceUrl);
    expect(visible?.applyUrl).toBe(posting.applyUrl);

    const results = searchJobs({
      query: 'warehouse operations',
      location: 'Minneapolis',
      employmentType: 'fulltime',
      workArrangement: 'onsite',
      sourceId: '',
      postedWithinDays: null,
      sort: 'relevance',
      page: 1,
      pageSize: 10,
      minScore: 0,
      hasDescription: true
    });
    expect(results.jobs.some((job) => job.id === firstId)).toBe(true);
    expect(results.total).toBe(1);

    expect(listLocalJobsForFederation({ query: 'warehouse' })).toHaveLength(0);
  });
});
