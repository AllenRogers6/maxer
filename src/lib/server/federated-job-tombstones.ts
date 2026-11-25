import { getDatabase } from './db/index.js';
import { clusterSourceKey } from './cluster.js';

const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NODE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const REMOTE_JOB_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const SOURCE_KEY_PATTERN = /^[a-f0-9]{64}$/;

export interface FederatedJobTombstone {
  originNodeId: string;
  remoteJobId: string;
  removedAt: string;
  expiresAt: string;
}

export interface FederatedSourceTombstone {
  originNodeId: string;
  sourceKey: string;
  removedAt: string;
  expiresAt: string;
}

function localNodeId(): string | null {
  const value = process.env.MAXER_CLUSTER_NODE_ID?.trim() ?? '';
  return NODE_ID_PATTERN.test(value) ? value : null;
}

function expiryFor(nowMs: number): { removedAt: string; expiresAt: string } {
  return {
    removedAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(nowMs + TOMBSTONE_TTL_MS).toISOString()
  };
}

function writeJobTombstone(client: ReturnType<typeof getDatabase>['sqlite'], originNodeId: string, remoteJobId: string, nowMs: number): void {
  const { removedAt, expiresAt } = expiryFor(nowMs);
  client.prepare(
    'INSERT INTO federated_job_tombstones (origin_node_id, remote_job_id, removed_at, expires_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(origin_node_id, remote_job_id) DO UPDATE SET removed_at = excluded.removed_at, expires_at = excluded.expires_at'
  ).run(originNodeId, remoteJobId, removedAt, expiresAt);
}

function writeSourceTombstone(client: ReturnType<typeof getDatabase>['sqlite'], originNodeId: string, sourceKey: string, nowMs: number): void {
  const { removedAt, expiresAt } = expiryFor(nowMs);
  client.prepare(
    'INSERT INTO federated_source_tombstones (origin_node_id, source_key, removed_at, expires_at) VALUES (?, ?, ?, ?) ' +
    'ON CONFLICT(origin_node_id, source_key) DO UPDATE SET ' +
      'removed_at = MAX(federated_source_tombstones.removed_at, excluded.removed_at), ' +
      'expires_at = MAX(federated_source_tombstones.expires_at, excluded.expires_at)'
  ).run(originNodeId, sourceKey, removedAt, expiresAt);
}

export function recordLocalJobDeletionTombstone(remoteJobId: string, nowMs = Date.now()): boolean {
  const originNodeId = localNodeId();
  if (!originNodeId || !REMOTE_JOB_ID_PATTERN.test(remoteJobId)) return false;
  const client = getDatabase().sqlite;
  const sourceBacked = client.prepare(
    'SELECT 1 FROM job_source_records WHERE job_posting_id = ? ' +
    'UNION ALL SELECT 1 FROM custom_feed_job_records WHERE job_posting_id = ? LIMIT 1'
  ).get(remoteJobId, remoteJobId);
  if (!sourceBacked) return false;
  writeJobTombstone(client, originNodeId, remoteJobId, nowMs);
  return true;
}

export function recordLocalJobDeletionTombstones(nowMs = Date.now()): number {
  const originNodeId = localNodeId();
  if (!originNodeId) return 0;
  const client = getDatabase().sqlite;
  return client.transaction(() => {
    const localJobs = client.prepare(
      'SELECT DISTINCT job.id FROM job_postings job WHERE ' +
      'EXISTS (SELECT 1 FROM job_source_records source WHERE source.job_posting_id = job.id) ' +
      'OR EXISTS (SELECT 1 FROM custom_feed_job_records feed WHERE feed.job_posting_id = job.id)'
    ).all() as Array<{ id: string }>;
    const removed = expiryFor(nowMs);
    const insert = client.prepare(
      'INSERT INTO federated_job_tombstones (origin_node_id, remote_job_id, removed_at, expires_at) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT(origin_node_id, remote_job_id) DO UPDATE SET removed_at = excluded.removed_at, expires_at = excluded.expires_at'
    );
    for (const job of localJobs) insert.run(originNodeId, job.id, removed.removedAt, removed.expiresAt);
    return localJobs.length;
  }).immediate();
}

export function listLocalFederatedJobTombstones(limit = 1000, nowMs = Date.now()): FederatedJobTombstone[] {
  const originNodeId = localNodeId();
  if (!originNodeId) return [];
  const client = getDatabase().sqlite;
  const now = new Date(nowMs).toISOString();
  client.prepare('DELETE FROM federated_job_tombstones WHERE expires_at <= ?').run(now);
  return client.prepare(
    'SELECT origin_node_id AS originNodeId, remote_job_id AS remoteJobId, ' +
    'removed_at AS removedAt, expires_at AS expiresAt FROM federated_job_tombstones ' +
    'WHERE origin_node_id = ? AND expires_at > ? ORDER BY removed_at DESC, remote_job_id LIMIT ?'
  ).all(originNodeId, now, Math.max(1, Math.min(5000, Math.floor(limit)))) as FederatedJobTombstone[];
}

export function applyFederatedJobTombstone(originNodeId: string, remoteJobId: string, nowMs = Date.now()): boolean {
  if (!NODE_ID_PATTERN.test(originNodeId) || !REMOTE_JOB_ID_PATTERN.test(remoteJobId)) return false;
  const client = getDatabase().sqlite;
  return client.transaction(() => {
    const mirror = client.prepare(
      'SELECT job_posting_id AS jobPostingId FROM federated_job_records ' +
      'WHERE origin_node_id = ? AND remote_job_id = ?'
    ).get(originNodeId, remoteJobId) as { jobPostingId: string } | undefined;
    if (!mirror) return false;
    writeJobTombstone(client, originNodeId, remoteJobId, nowMs);

    client.prepare('DELETE FROM federated_job_sources WHERE origin_node_id = ? AND remote_job_id = ?')
      .run(originNodeId, remoteJobId);
    client.prepare('DELETE FROM federated_job_records WHERE origin_node_id = ? AND remote_job_id = ?')
      .run(originNodeId, remoteJobId);

    const otherSources = client.prepare(
      'SELECT 1 FROM job_postings WHERE id = ? AND manual_url IS NOT NULL ' +
      'UNION ALL SELECT 1 FROM job_source_records WHERE job_posting_id = ? ' +
      'UNION ALL SELECT 1 FROM custom_feed_job_records WHERE job_posting_id = ? ' +
      'UNION ALL SELECT 1 FROM federated_job_records WHERE job_posting_id = ? LIMIT 1'
    ).get(mirror.jobPostingId, mirror.jobPostingId, mirror.jobPostingId, mirror.jobPostingId);
    if (!otherSources) {
      client.prepare("UPDATE job_postings SET status = 'closed', last_verified_at = ?, likely_stale = 0 WHERE id = ?")
        .run(new Date(nowMs).toISOString(), mirror.jobPostingId);
    }
    return true;
  }).immediate();
}

export function recordLocalSourceDeletionTombstone(sourceKey: string, nowMs = Date.now()): boolean {
  const originNodeId = localNodeId();
  if (!originNodeId || !SOURCE_KEY_PATTERN.test(sourceKey)) return false;
  writeSourceTombstone(getDatabase().sqlite, originNodeId, sourceKey, nowMs);
  return true;
}

export function recordLocalSourceDeletionTombstones(nowMs = Date.now()): number {
  const originNodeId = localNodeId();
  if (!originNodeId) return 0;
  const client = getDatabase().sqlite;
  const sources = client.prepare(
    'SELECT id, kind, identifier FROM source_configurations'
  ).all() as Array<{ id: string; kind: string; identifier: string }>;
  const feeds = client.prepare(
    'SELECT id, feed_url AS identifier FROM custom_feeds'
  ).all() as Array<{ id: string; identifier: string }>;
  const sourceKeys = [
    ...sources.map((source) => clusterSourceKey(source.kind, source.identifier)),
    ...feeds.map((feed) => clusterSourceKey('custom_feed', feed.identifier))
  ];
  return client.transaction(() => {
    for (const sourceKey of sourceKeys) writeSourceTombstone(client, originNodeId, sourceKey, nowMs);
    return sourceKeys.length;
  }).immediate();
}

export function listLocalFederatedSourceTombstones(limit = 5000, nowMs = Date.now()): FederatedSourceTombstone[] {
  const originNodeId = localNodeId();
  if (!originNodeId) return [];
  const client = getDatabase().sqlite;
  const now = new Date(nowMs).toISOString();
  client.prepare('DELETE FROM federated_source_tombstones WHERE expires_at <= ?').run(now);
  return client.prepare(
    'SELECT origin_node_id AS originNodeId, source_key AS sourceKey, removed_at AS removedAt, expires_at AS expiresAt ' +
    'FROM federated_source_tombstones WHERE origin_node_id = ? AND expires_at > ? ORDER BY removed_at DESC, source_key LIMIT ?'
  ).all(originNodeId, now, Math.max(1, Math.min(5000, Math.floor(limit)))) as FederatedSourceTombstone[];
}

export function applyFederatedSourceTombstone(tombstone: FederatedSourceTombstone, nowMs = Date.now()): boolean {
  const { originNodeId, sourceKey, removedAt, expiresAt } = tombstone;
  const removedAtMs = Date.parse(removedAt);
  const expiresAtMs = Date.parse(expiresAt);
  if (!NODE_ID_PATTERN.test(originNodeId) || !SOURCE_KEY_PATTERN.test(sourceKey) ||
      !Number.isFinite(removedAtMs) || !Number.isFinite(expiresAtMs) ||
      removedAtMs > nowMs + 5 * 60 * 1000 || expiresAtMs <= removedAtMs ||
      expiresAtMs <= nowMs || expiresAtMs > removedAtMs + TOMBSTONE_TTL_MS + 5 * 60 * 1000) return false;

  const client = getDatabase().sqlite;
  return client.transaction(() => {
    client.prepare(
      'INSERT INTO federated_source_tombstones (origin_node_id, source_key, removed_at, expires_at) VALUES (?, ?, ?, ?) ' +
      'ON CONFLICT(origin_node_id, source_key) DO UPDATE SET ' +
      'removed_at = MAX(federated_source_tombstones.removed_at, excluded.removed_at), ' +
      'expires_at = MAX(federated_source_tombstones.expires_at, excluded.expires_at)'
    ).run(originNodeId, sourceKey, removedAt, expiresAt);

    const affected = client.prepare(
      'SELECT DISTINCT record.remote_job_id AS remoteJobId, record.job_posting_id AS jobPostingId ' +
      'FROM federated_job_sources source JOIN federated_job_records record ' +
      'ON record.origin_node_id = source.origin_node_id AND record.remote_job_id = source.remote_job_id ' +
      'WHERE source.origin_node_id = ? AND source.source_key = ?'
    ).all(originNodeId, sourceKey) as Array<{ remoteJobId: string; jobPostingId: string }>;

    client.prepare('DELETE FROM federated_job_sources WHERE origin_node_id = ? AND source_key = ?')
      .run(originNodeId, sourceKey);
    const deleteMirror = client.prepare(
      'DELETE FROM federated_job_records WHERE origin_node_id = ? AND remote_job_id = ? ' +
      'AND NOT EXISTS (SELECT 1 FROM federated_job_sources WHERE origin_node_id = ? AND remote_job_id = ?)'
    );
    const hasOtherSource = client.prepare(
      'SELECT 1 FROM job_postings WHERE id = ? AND manual_url IS NOT NULL ' +
      'UNION ALL SELECT 1 FROM job_source_records WHERE job_posting_id = ? ' +
      'UNION ALL SELECT 1 FROM custom_feed_job_records WHERE job_posting_id = ? ' +
      'UNION ALL SELECT 1 FROM federated_job_records WHERE job_posting_id = ? LIMIT 1'
    );
    const closePosting = client.prepare(
      "UPDATE job_postings SET status = 'closed', last_verified_at = ?, likely_stale = 0 WHERE id = ?"
    );
    const timestamp = new Date(nowMs).toISOString();
    for (const mirror of affected) {
      deleteMirror.run(originNodeId, mirror.remoteJobId, originNodeId, mirror.remoteJobId);
      if (!hasOtherSource.get(mirror.jobPostingId, mirror.jobPostingId, mirror.jobPostingId, mirror.jobPostingId)) {
        closePosting.run(timestamp, mirror.jobPostingId);
      }
    }
    return true;
  }).immediate();
}
