import { getDatabase } from './db/index.js';
import { invalidateRecommendationCache } from './jobs.js';

const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NODE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/i;
const REMOTE_JOB_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export interface FederatedJobTombstone {
  originNodeId: string;
  remoteJobId: string;
  removedAt: string;
  expiresAt: string;
}

function localNodeId(): string | null {
  const value = process.env.MAXER_CLUSTER_NODE_ID?.trim() ?? '';
  return NODE_ID_PATTERN.test(value) ? value : null;
}

export function recordLocalJobDeletionTombstones(nowMs = Date.now()): number {
  const originNodeId = localNodeId();
  if (!originNodeId) return 0;
  const client = getDatabase().sqlite;
  const removedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + TOMBSTONE_TTL_MS).toISOString();
  return client.transaction(() => {
    const localJobs = client.prepare(
      'SELECT DISTINCT job.id FROM job_postings job WHERE ' +
      'EXISTS (SELECT 1 FROM job_source_records source WHERE source.job_posting_id = job.id) ' +
      'OR EXISTS (SELECT 1 FROM custom_feed_job_records feed WHERE feed.job_posting_id = job.id)'
    ).all() as Array<{ id: string }>;
    const insert = client.prepare(
      'INSERT INTO federated_job_tombstones (origin_node_id, remote_job_id, removed_at, expires_at) ' +
      'VALUES (?, ?, ?, ?) ON CONFLICT(origin_node_id, remote_job_id) DO UPDATE SET ' +
      'removed_at = excluded.removed_at, expires_at = excluded.expires_at'
    );
    for (const job of localJobs) insert.run(originNodeId, job.id, removedAt, expiresAt);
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

export function applyFederatedJobTombstone(
  originNodeId: string,
  remoteJobId: string,
  nowMs = Date.now()
): boolean {
  if (!NODE_ID_PATTERN.test(originNodeId) || !REMOTE_JOB_ID_PATTERN.test(remoteJobId)) return false;
  const client = getDatabase().sqlite;
  return client.transaction(() => {
    const mirror = client.prepare(
      'SELECT job_posting_id AS jobPostingId FROM federated_job_records ' +
      'WHERE origin_node_id = ? AND remote_job_id = ?'
    ).get(originNodeId, remoteJobId) as { jobPostingId: string } | undefined;
    if (!mirror) return false;
    client.prepare('DELETE FROM federated_job_records WHERE origin_node_id = ? AND remote_job_id = ?')
      .run(originNodeId, remoteJobId);
    const otherSources = client.prepare(
      'SELECT 1 FROM job_postings WHERE id = ? AND manual_url IS NOT NULL ' +
      'UNION ALL SELECT 1 FROM job_source_records WHERE job_posting_id = ? ' +
      'UNION ALL SELECT 1 FROM custom_feed_job_records WHERE job_posting_id = ? ' +
      'UNION ALL SELECT 1 FROM federated_job_records WHERE job_posting_id = ? LIMIT 1'
    ).get(mirror.jobPostingId, mirror.jobPostingId, mirror.jobPostingId, mirror.jobPostingId);
    if (!otherSources) {
      const timestamp = new Date(nowMs).toISOString();
      client.prepare("UPDATE job_postings SET status = 'closed', last_verified_at = ?, likely_stale = 0 WHERE id = ?")
        .run(timestamp, mirror.jobPostingId);
      invalidateRecommendationCache();
    }
    return true;
  }).immediate();
}
