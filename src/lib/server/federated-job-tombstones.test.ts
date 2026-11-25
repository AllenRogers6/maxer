import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addManualJob, addSource, deleteSourceConfiguration, hardDeleteJobPosting, listLocalJobsForFederation, saveFederatedJobMirror } from './jobs.js';
import { clusterSourceKey } from './cluster.js';
import {
  applyFederatedJobTombstone,
  applyFederatedSourceTombstone,
  listLocalFederatedJobTombstones,
  listLocalFederatedSourceTombstones,
  recordLocalJobDeletionTombstone,
  recordLocalJobDeletionTombstones,
  recordLocalSourceDeletionTombstone
} from './federated-job-tombstones.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalNodeId = process.env.MAXER_CLUSTER_NODE_ID;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-federated-tombstones-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  process.env.MAXER_CLUSTER_NODE_ID = 'node-origin';
  getDatabase();
});

afterEach(() => {
  const client = getDatabase().sqlite;
  client.prepare('DELETE FROM federated_job_sources').run();
  client.prepare('DELETE FROM federated_job_tombstones').run();
  client.prepare('DELETE FROM federated_source_tombstones').run();
  client.prepare('DELETE FROM job_postings').run();
  client.prepare('DELETE FROM source_configurations').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalNodeId === undefined) delete process.env.MAXER_CLUSTER_NODE_ID;
  else process.env.MAXER_CLUSTER_NODE_ID = originalNodeId;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('federated job deletion tombstones', () => {
  it('records local job removals for 30 days without tombstoning peer mirrors', () => {
    const local = addManualJob({
      title: 'Local job to remove',
      employerName: 'Local employer',
      locationText: 'Minneapolis, MN',
      url: 'https://jobs.example.test/local-to-remove'
    });
    const source = addSource({ kind: 'greenhouse', displayName: 'Tombstone test source', identifier: 'tombstone-test-board' });
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(
      'INSERT INTO job_source_records (id, job_posting_id, source_configuration_id, source_job_id, source_url, apply_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('tombstone-local-source', local.id, source.id, 'local-tombstone-job', 'https://jobs.example.test/local-to-remove', 'https://jobs.example.test/local-to-remove/apply', now);
    saveFederatedJobMirror({
      id: 'remote-posting-1',
      title: 'Remote peer job',
      employerName: 'Peer employer',
      locationText: 'Saint Paul, MN',
      employmentType: null,
      workArrangement: null,
      payMinCents: null,
      payMaxCents: null,
      payPeriod: null,
      currency: null,
      descriptionText: 'Remote peer job details.',
      manualUrl: null,
      postedAt: null,
      status: 'active',
      firstSeenAt: now,
      lastSeenAt: now,
      lastVerifiedAt: null,
      sourceUrl: 'https://peer.example.test/jobs/1',
      applyUrl: 'https://peer.example.test/jobs/1/apply',
      sourceNames: 'Peer source',
      isGovernment: false
    }, 'node-peer');

    expect(recordLocalJobDeletionTombstones(1_000_000)).toBeGreaterThanOrEqual(1);
    const tombstones = listLocalFederatedJobTombstones(100, 1_000_001);
    expect(tombstones.some((item) => item.remoteJobId === local.id)).toBe(true);
    expect(tombstones.some((item) => item.remoteJobId === 'remote-posting-1')).toBe(false);
    expect(Date.parse(tombstones[0]!.expiresAt) - Date.parse(tombstones[0]!.removedAt)).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it('does not publish manual-only postings because peers never receive them', () => {
    addManualJob({
      title: 'Manual-only local job',
      employerName: 'Manual employer',
      locationText: 'Minneapolis, MN',
      url: 'https://jobs.example.test/manual-only'
    });
    expect(recordLocalJobDeletionTombstones(2_000_000)).toBe(0);
    expect(listLocalFederatedJobTombstones(100, 2_000_001)).toHaveLength(0);
  });

  it('removes only the authenticated origin mirror and closes the posting when no other source remains', () => {
    const now = new Date().toISOString();
    const posting = {
      id: 'remote-posting-close',
      title: 'Remote job removed upstream',
      employerName: 'Peer employer',
      locationText: 'Minneapolis, MN',
      employmentType: null,
      workArrangement: null,
      payMinCents: null,
      payMaxCents: null,
      payPeriod: null,
      currency: null,
      descriptionText: 'Remote peer job details.',
      manualUrl: null,
      postedAt: null,
      status: 'active' as const,
      firstSeenAt: now,
      lastSeenAt: now,
      lastVerifiedAt: null,
      sourceUrl: 'https://peer.example.test/jobs/close',
      applyUrl: 'https://peer.example.test/jobs/close/apply',
      sourceNames: 'Peer source',
      isGovernment: false
    };
    const id = saveFederatedJobMirror(posting, 'node-peer');
    expect(id).toBeTruthy();
    expect(applyFederatedJobTombstone('node-other', posting.id)).toBe(false);
    expect(applyFederatedJobTombstone('node-peer', posting.id)).toBe(true);
    expect(getDatabase().sqlite.prepare('SELECT status FROM job_postings WHERE id = ?').get(id)).toMatchObject({ status: 'closed' });
    expect(getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM federated_job_records WHERE remote_job_id = ?').get(posting.id)).toMatchObject({ count: 0 });
  });

  it('does not close a posting while another peer source still owns it', () => {
    const now = new Date().toISOString();
    const posting = {
      id: 'remote-posting-shared',
      title: 'Shared source posting',
      employerName: 'Peer employer',
      locationText: 'Minneapolis, MN',
      employmentType: null,
      workArrangement: null,
      payMinCents: null,
      payMaxCents: null,
      payPeriod: null,
      currency: null,
      descriptionText: 'Remote peer job details.',
      manualUrl: null,
      postedAt: null,
      status: 'active' as const,
      firstSeenAt: now,
      lastSeenAt: now,
      lastVerifiedAt: null,
      sourceUrl: 'https://peer.example.test/jobs/shared',
      applyUrl: 'https://peer.example.test/jobs/shared/apply',
      sourceNames: 'Peer source',
      isGovernment: false
    };
    const id = saveFederatedJobMirror(posting, 'node-peer');
    saveFederatedJobMirror({ ...posting, id: 'remote-posting-shared-two' }, 'node-peer-2');
    expect(applyFederatedJobTombstone('node-peer', posting.id)).toBe(true);
    expect(getDatabase().sqlite.prepare('SELECT status FROM job_postings WHERE id = ?').get(id)).toMatchObject({ status: 'active' });
  });

  it('propagates source deletion selectively for jobs shared by multiple feeds', () => {
    const sourceA = 'a'.repeat(64);
    const sourceB = 'b'.repeat(64);
    const now = new Date().toISOString();
    const posting = {
      id: 'peer-job-two-sources',
      title: 'Job from two sources',
      employerName: 'Peer employer',
      locationText: 'Minneapolis, MN',
      employmentType: null,
      workArrangement: null,
      payMinCents: null,
      payMaxCents: null,
      payPeriod: null,
      currency: null,
      descriptionText: 'Shared source posting.',
      manualUrl: null,
      postedAt: null,
      status: 'active' as const,
      firstSeenAt: now,
      lastSeenAt: now,
      lastVerifiedAt: null,
      sourceUrl: 'https://peer.example.test/shared-job',
      applyUrl: 'https://peer.example.test/shared-job/apply',
      sourceNames: 'Source A, Source B',
      sourceKeys: [sourceA, sourceB],
      isGovernment: false
    };
    const id = saveFederatedJobMirror(posting, 'node-peer');
    expect(id).toBeTruthy();
    expect(getDatabase().sqlite.prepare(
      'SELECT source_key AS sourceKey FROM federated_job_sources WHERE origin_node_id = ? AND remote_job_id = ? ORDER BY source_key'
    ).all('node-peer', posting.id)).toEqual([{ sourceKey: sourceA }, { sourceKey: sourceB }]);

    const removedAt = new Date().toISOString();
    const tombstoneA = {
      originNodeId: 'node-peer',
      sourceKey: sourceA,
      removedAt,
      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString()
    };
    expect(applyFederatedSourceTombstone(tombstoneA)).toBe(true);
    expect(getDatabase().sqlite.prepare(
      'SELECT source_key AS sourceKey FROM federated_job_sources WHERE origin_node_id = ? AND remote_job_id = ?'
    ).all('node-peer', posting.id)).toEqual([{ sourceKey: sourceB }]);
    expect(getDatabase().sqlite.prepare(
      'SELECT 1 FROM federated_job_records WHERE origin_node_id = ? AND remote_job_id = ?'
    ).get('node-peer', posting.id)).toBeTruthy();
    expect(getDatabase().sqlite.prepare('SELECT status FROM job_postings WHERE id = ?').get(id))
      .toMatchObject({ status: 'active' });

    const tombstoneB = {
      originNodeId: 'node-peer',
      sourceKey: sourceB,
      removedAt,
      expiresAt: new Date(Date.now() + 30 * 86400000).toISOString()
    };
    expect(applyFederatedSourceTombstone(tombstoneB)).toBe(true);
    expect(getDatabase().sqlite.prepare(
      'SELECT 1 FROM federated_job_records WHERE origin_node_id = ? AND remote_job_id = ?'
    ).get('node-peer', posting.id)).toBeUndefined();
    expect(getDatabase().sqlite.prepare('SELECT status FROM job_postings WHERE id = ?').get(id))
      .toMatchObject({ status: 'closed' });
    const peerTombstones = getDatabase().sqlite.prepare(
      'SELECT source_key AS sourceKey FROM federated_source_tombstones WHERE origin_node_id = ?'
    ).all('node-peer') as Array<{ sourceKey: string }>;
    expect(peerTombstones.map((item) => item.sourceKey))
      .toEqual(expect.arrayContaining([sourceA, sourceB]));
  });

  it('rolls back a peer import if its source-key mapping cannot be stored', () => {
    const now = new Date().toISOString();
    const sourceKey = 'd'.repeat(64);
    const client = getDatabase().sqlite;
    client.exec(`
      CREATE TRIGGER fail_federated_source_mapping
      BEFORE INSERT ON federated_job_sources
      BEGIN
        SELECT RAISE(ABORT, 'forced source mapping failure');
      END;
    `);
    try {
      expect(() => saveFederatedJobMirror({
        id: 'atomic-peer-import',
        title: 'Atomic import rollback role',
        employerName: 'Atomic rollback employer',
        locationText: 'Minneapolis, MN',
        employmentType: null,
        workArrangement: null,
        payMinCents: null,
        payMaxCents: null,
        payPeriod: null,
        currency: null,
        descriptionText: 'An import used to verify transaction rollback.',
        manualUrl: null,
        postedAt: null,
        status: 'active',
        firstSeenAt: now,
        lastSeenAt: now,
        lastVerifiedAt: null,
        sourceUrl: 'https://peer.example.test/atomic-import',
        applyUrl: null,
        sourceNames: 'Peer source',
        sourceKeys: [sourceKey],
        isGovernment: false
      }, 'node-peer')).toThrow('forced source mapping failure');

      expect(client.prepare(
        'SELECT 1 FROM job_postings WHERE title = ? AND employer_name = ? LIMIT 1'
      ).get('Atomic import rollback role', 'Atomic rollback employer')).toBeUndefined();
      expect(client.prepare(
        'SELECT 1 FROM federated_job_records WHERE origin_node_id = ? AND remote_job_id = ?'
      ).get('node-peer', 'atomic-peer-import')).toBeUndefined();
    } finally {
      client.exec('DROP TRIGGER IF EXISTS fail_federated_source_mapping');
    }
  });

  it('stores a source tombstone before mirrors exist and refuses replayed jobs', () => {
    const sourceKey = 'c'.repeat(64);
    const now = Date.now();
    const tombstone = {
      originNodeId: 'node-peer',
      sourceKey,
      removedAt: new Date(now - 1000).toISOString(),
      expiresAt: new Date(now + 30 * 86400000).toISOString()
    };
    expect(applyFederatedSourceTombstone(tombstone, now)).toBe(true);
    expect(getDatabase().sqlite.prepare(
      'SELECT source_key AS sourceKey FROM federated_source_tombstones WHERE origin_node_id = ?'
    ).get('node-peer')).toMatchObject({ sourceKey });
    const saved = saveFederatedJobMirror({
      id: 'replayed-deleted-source-job',
      title: 'Previously removed source posting',
      employerName: 'Peer employer',
      locationText: 'Minneapolis, MN',
      employmentType: null,
      workArrangement: null,
      payMinCents: null,
      payMaxCents: null,
      payPeriod: null,
      currency: null,
      descriptionText: 'This should not return.',
      manualUrl: null,
      postedAt: null,
      status: 'active',
      firstSeenAt: new Date(now).toISOString(),
      lastSeenAt: new Date(now).toISOString(),
      lastVerifiedAt: null,
      sourceUrl: 'https://peer.example.test/deleted',
      applyUrl: null,
      sourceNames: 'Deleted source',
      sourceKeys: [sourceKey],
      isGovernment: false
    }, 'node-peer');
    expect(saved).toBeNull();
    expect(getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM federated_job_records WHERE origin_node_id = ? AND remote_job_id = ?'
    ).get('node-peer', 'replayed-deleted-source-job')).toMatchObject({ count: 0 });
  });

  it('publishes source-configuration tombstones and removes source-only orphaned jobs', () => {
    const source = addSource({ kind: 'greenhouse', displayName: 'Removable board', identifier: 'remove-board' });
    const job = addManualJob({
      title: 'Source-owned posting',
      employerName: 'Local employer',
      locationText: 'Minneapolis, MN',
      url: 'https://jobs.example.test/source-owned'
    });
    getDatabase().sqlite.prepare('UPDATE job_postings SET manual_url = NULL WHERE id = ?').run(job.id);
    getDatabase().sqlite.prepare(
      'INSERT INTO job_source_records (id, job_posting_id, source_configuration_id, source_job_id, source_url, apply_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('source-remove-record', job.id, source.id, 'source-job-1', 'https://jobs.example.test/source-owned', null, new Date().toISOString());

    expect(deleteSourceConfiguration(source.id)).toBe(true);
    expect(getDatabase().sqlite.prepare('SELECT 1 FROM source_configurations WHERE id = ?').get(source.id)).toBeUndefined();
    expect(getDatabase().sqlite.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(job.id)).toBeUndefined();
    expect(listLocalFederatedSourceTombstones().some((item) =>
      item.sourceKey === clusterSourceKey('greenhouse', 'remove-board')
    )).toBe(true);
    expect(listLocalFederatedJobTombstones().some((item) => item.remoteJobId === job.id)).toBe(true);
  });

  it('hard-deletes an individual source-backed job and publishes a tombstone', () => {
    const source = addSource({ kind: 'greenhouse', displayName: 'Hard delete board', identifier: 'hard-delete-board' });
    const job = addManualJob({
      title: 'Job to hard delete',
      employerName: 'Local employer',
      locationText: 'Minneapolis, MN',
      url: 'https://jobs.example.test/hard-delete'
    });
    getDatabase().sqlite.prepare('UPDATE job_postings SET manual_url = NULL WHERE id = ?').run(job.id);
    getDatabase().sqlite.prepare(
      'INSERT INTO job_source_records (id, job_posting_id, source_configuration_id, source_job_id, source_url, apply_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('hard-delete-record', job.id, source.id, 'hard-delete-source-job', 'https://jobs.example.test/hard-delete', null, new Date().toISOString());
    expect(hardDeleteJobPosting(job.id)).toBe(true);
    expect(getDatabase().sqlite.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(job.id)).toBeUndefined();
    expect(listLocalFederatedJobTombstones().some((item) => item.remoteJobId === job.id)).toBe(true);
  });

  it('prunes expired tombstones on read', () => {
    const now = Date.now();
    const removedAt = new Date(now).toISOString();
    const expiresAt = new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
    getDatabase().sqlite.prepare(
      'INSERT INTO federated_job_tombstones (origin_node_id, remote_job_id, removed_at, expires_at) VALUES (?, ?, ?, ?)'
    ).run('node-origin', 'expired-remote-job', removedAt, expiresAt);
    expect(listLocalFederatedJobTombstones(100, now + 31 * 24 * 60 * 60 * 1000)).toHaveLength(0);
    expect(getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM federated_job_tombstones').get())
      .toMatchObject({ count: 0 });
  });
});
