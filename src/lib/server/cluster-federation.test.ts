import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { isFederatedJobTombstone, isFederatedSourceTombstone } from './cluster-federation.js';
import { addManualJob, addSource, listLocalJobsForFederation, listJobs, saveFederatedJobMirror, searchJobs } from './jobs.js';
import { clusterSourceKey } from './cluster.js';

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

describe('federated source tombstone validation', () => {
  it('accepts only current, bounded source tombstones from the authenticated peer origin', () => {
    const now = Date.now();
    const tombstone = {
      originNodeId: 'node-peer',
      sourceKey: 'a'.repeat(64),
      removedAt: new Date(now - 1000).toISOString(),
      expiresAt: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString()
    };
    expect(isFederatedSourceTombstone(tombstone, 'node-peer')).toBe(true);
    expect(isFederatedSourceTombstone(tombstone, 'node-other')).toBe(false);
    expect(isFederatedSourceTombstone({ ...tombstone, sourceKey: '../private' }, 'node-peer')).toBe(false);
    expect(isFederatedSourceTombstone({ ...tombstone, extra: true }, 'node-peer')).toBe(false);
    expect(isFederatedSourceTombstone({
      ...tombstone,
      expiresAt: new Date(now + 31 * 24 * 60 * 60 * 1000).toISOString()
    }, 'node-peer')).toBe(false);
  });
});

describe('federated job mirrors', () => {
  it('exports stable source-generation hashes with each locally source-backed job', () => {
    const source = addSource({
      kind: 'greenhouse',
      displayName: 'Federation test board',
      identifier: 'federation-test-board'
    });
    const job = addManualJob({
      title: 'Federation source-linked posting',
      employerName: 'Local employer',
      locationText: 'Minneapolis, MN',
      url: 'https://jobs.example.com/federation-linked'
    });
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare('UPDATE job_postings SET manual_url = NULL WHERE id = ?').run(job.id);
    getDatabase().sqlite.prepare(
      'INSERT INTO job_source_records (id, job_posting_id, source_configuration_id, source_job_id, source_url, apply_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('federation-source-link', job.id, source.id, 'source-job-1',
      'https://jobs.example.com/federation-linked', null, now);

    const exported = listLocalJobsForFederation().find((item) => item.id === job.id);
    expect(exported?.sourceKeys).toEqual([
      clusterSourceKey('greenhouse', 'federation-test-board')
    ]);
  });

  it('keeps Himalayas jobs local and excludes expired listings from search', () => {
    const source = addSource({
      kind: 'himalayas',
      displayName: 'Himalayas US Remote Jobs',
      identifier: 'US'
    });
    const activeJob = addManualJob({
      title: 'Himalayas Remote Support Specialist',
      employerName: 'Example Remote',
      locationText: 'Remote · US eligible',
      url: 'https://himalayas.app'
    });
    const now = new Date().toISOString();
    const client = getDatabase().sqlite;
    client.prepare('UPDATE job_postings SET manual_url = NULL, valid_through = ? WHERE id = ?')
      .run(new Date(Date.now() + 86400000).toISOString(), activeJob.id);
    client.prepare(
      'INSERT INTO job_source_records (id, job_posting_id, source_configuration_id, source_job_id, source_url, apply_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('himalayas-active-source-record', activeJob.id, source.id, 'himalayas-active-1',
      'https://himalayas.app', 'https://apply.example.com/active', now);

    expect(listJobs(100).some((item) => item.id === activeJob.id)).toBe(true);
    expect(listLocalJobsForFederation().some((item) => item.id === activeJob.id)).toBe(false);
    const activeResults = searchJobs({
      query: 'Himalayas Remote Support Specialist',
      location: '',
      employmentType: '',
      workArrangement: '',
      sourceId: '',
      postedWithinDays: null,
      sort: 'relevance',
      page: 1,
      pageSize: 10,
      minScore: 0,
      hasDescription: false
    });
    expect(activeResults.jobs.some((item) => item.id === activeJob.id)).toBe(true);

    client.prepare('UPDATE job_postings SET valid_through = ? WHERE id = ?')
      .run(new Date(Date.now() - 60000).toISOString(), activeJob.id);
    expect(listJobs(100).some((item) => item.id === activeJob.id)).toBe(false);
    const expiredResults = searchJobs({
      query: 'Himalayas Remote Support Specialist',
      location: '',
      employmentType: '',
      workArrangement: '',
      sourceId: '',
      postedWithinDays: null,
      sort: 'relevance',
      page: 1,
      pageSize: 10,
      minScore: 0,
      hasDescription: false
    });
    expect(expiredResults.jobs.some((item) => item.id === activeJob.id)).toBe(false);
  });

  it('keeps Remotive listings in the local workspace and excludes them from federation', () => {
    const source = addSource({
      kind: 'remotive',
      displayName: 'Remotive Remote Jobs',
      identifier: 'global'
    });
    const job = addManualJob({
      title: 'Remote Customer Support Specialist',
      employerName: 'Example Remote Company',
      locationText: 'United States',
      url: 'https://remotive.com/remote-jobs/customer-service/support-specialist-123'
    });
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(
      'INSERT INTO job_source_records (id, job_posting_id, source_configuration_id, source_job_id, source_url, apply_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('remotive-source-record', job.id, source.id, '123',
      'https://remotive.com/remote-jobs/customer-service/support-specialist-123',
      'https://remotive.com/remote-jobs/customer-service/support-specialist-123', now);

    expect(listJobs(100).some((item) => item.id === job.id)).toBe(true);
    expect(listLocalJobsForFederation().some((item) => item.id === job.id)).toBe(false);
  });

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

    const client = getDatabase().sqlite;
    const initialPostingCount = (client.prepare('SELECT COUNT(*) AS count FROM job_postings').get() as { count: number }).count;
    const firstId = saveFederatedJobMirror(posting, 'source-node-a');
    const secondId = saveFederatedJobMirror({ ...posting, id: 'remote-posting-2' }, 'source-node-b');

    expect(firstId).toBeTruthy();
    expect(secondId).toBe(firstId);

    const postingCount = client.prepare('SELECT COUNT(*) AS count FROM job_postings').get() as { count: number };
    const mirrorCount = client.prepare('SELECT COUNT(*) AS count FROM federated_job_records').get() as { count: number };
    expect(postingCount.count).toBe(initialPostingCount + 1);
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
