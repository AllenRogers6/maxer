import { randomInt } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { getSourceAdapter } from './source-adapters.js';
import type { SourceKind } from './sources.js';
import { clusterSourceOwnedByThisNode, isClusterManaged } from './cluster.js';

const TASK_ID = 'scheduled-search';
const HEARTBEAT_ACTIVE_MS = 90000;
const LEASE_MS = 10 * 60 * 1000;
const SOURCE_CRAWL_SPACING_MS = Math.max(1000, Math.min(60000, Number(process.env.MAXER_SOURCE_CRAWL_SPACING_MS) || 3000));
const SOURCE_CRAWL_HOST_CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.MAXER_SOURCE_CRAWL_HOST_CONCURRENCY) || 2));
const QUEUE_SHARD_COUNT = Math.max(1, Math.min(256, Number.parseInt(process.env.MAXER_QUEUE_SHARD_COUNT ?? '1', 10) || 1));
const QUEUE_SHARD_INDEX = Math.max(0, Math.min(QUEUE_SHARD_COUNT - 1, Number.parseInt(process.env.MAXER_QUEUE_SHARD_INDEX ?? '0', 10) || 0));
let shardAssignmentsInitialized = false;
function assignedShard(kind: string, identifier: string): number {
  const value = kind + ':' + identifier.toLocaleLowerCase();
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) { hash ^= value.charCodeAt(index); hash = Math.imul(hash, 16777619); }
  return (hash >>> 0) % QUEUE_SHARD_COUNT;
}

export interface SearchSchedule {
  enabled: boolean;
  intervalMinutes: number;
  nextRunAt: string | null;
  lastCompletedAt: string | null;
  lastError: string | null;
  workerActive: boolean;
}

export interface SourceCrawlTask {
  sourceId: string;
  sourceKind: string;
  sourceName: string;
  identifier: string;
  crawlTier: 'hot' | 'active' | 'cold';
  consecutiveFailures: number;
  zeroJobStreak: number;
  intervalMinutes: number;
}

export function getSearchSchedule(): SearchSchedule {
  const client = getDatabase().sqlite;
  const task = client.prepare('SELECT enabled, interval_minutes, next_run_at, last_completed_at, last_error FROM scheduled_tasks WHERE id = ?')
    .get(TASK_ID) as { enabled: number; interval_minutes: number; next_run_at: string | null; last_completed_at: string | null; last_error: string | null } | undefined;
  const heartbeat = client.prepare('SELECT MAX(heartbeat_at) AS heartbeat_at FROM worker_heartbeats').get() as { heartbeat_at: string | null };
  const heartbeatAt = heartbeat.heartbeat_at ? Date.parse(heartbeat.heartbeat_at) : 0;
  const nextCrawlAt = new Date().toISOString();
  const nextCrawl = client.prepare(`
    SELECT MIN(state.next_crawl_at) AS next_crawl_at
    FROM source_crawl_state state
    JOIN source_configurations source ON source.id = state.source_configuration_id
    WHERE source.enabled = 1
      AND (
        source.kind IN ('greenhouse','lever','ashby','breezy','recruitee','teamtailor','workday','smartrecruiters','workable','personio','jobicy','remoteok','adzuna','usajobs','careeronestop','jooble','himalayas','remotive')
        OR EXISTS (
          SELECT 1 FROM source_access_policies policy
          WHERE policy.source_configuration_id = source.id
            AND policy.status = 'approved'
            AND (policy.approval_expires_at IS NULL OR policy.approval_expires_at > ?)
        )
      )
  `).get(nextCrawlAt) as { next_crawl_at: string | null };
  return {
    enabled: Boolean(task?.enabled),
    intervalMinutes: task?.interval_minutes ?? 1440,
    nextRunAt: task?.enabled ? nextCrawl.next_crawl_at ?? task.next_run_at : null,
    lastCompletedAt: task?.last_completed_at ?? null,
    lastError: task?.last_error ?? null,
    workerActive: heartbeatAt > 0 && Date.now() - heartbeatAt < HEARTBEAT_ACTIVE_MS
  };
}

export function updateSearchSchedule(enabled: boolean, intervalMinutes: number): void {
  const now = new Date();
  const timestamp = now.toISOString();
  const nextRunAt = enabled ? timestamp : null;
  const client = getDatabase().sqlite;
  client.prepare(`
    INSERT INTO scheduled_tasks (id, task_type, enabled, interval_minutes, next_run_at, created_at, updated_at)
    VALUES (?, 'search', ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, interval_minutes = excluded.interval_minutes,
      next_run_at = excluded.next_run_at, lease_owner = NULL, lease_expires_at = NULL, attempts = 0,
      last_error = NULL, updated_at = excluded.updated_at
  `).run(TASK_ID, enabled ? 1 : 0, intervalMinutes, nextRunAt, timestamp, timestamp);
  if (!enabled) {
    client.prepare('UPDATE source_crawl_state SET lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE lease_owner IS NOT NULL')
      .run(timestamp);
    client.prepare('UPDATE source_crawl_host_state SET next_start_at = NULL, updated_at = ?').run(timestamp);
  }
}

export function heartbeatWorker(workerId: string, startedAt: string): void {
  const now = new Date().toISOString();
  const client = getDatabase().sqlite;
  client.prepare(`
    INSERT INTO worker_heartbeats (worker_id, started_at, heartbeat_at) VALUES (?, ?, ?)
    ON CONFLICT(worker_id) DO UPDATE SET heartbeat_at = excluded.heartbeat_at
  `).run(workerId, startedAt, now);
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  client.prepare('DELETE FROM worker_heartbeats WHERE heartbeat_at < ?').run(cutoff);
}


function sourceHostKey(kind: string, identifier: string): string {
  if (kind === 'rippling') return 'api.rippling.com';
  if (kind === 'jazzhr') return 'app.jazz.co';
  if (kind === 'workday') return identifier.split('/')[0]?.toLowerCase() ?? '';
  if (kind === 'public_page' || ['bamboohr','paylocity','ukg','oracle_recruiting','successfactors','icims','neogov'].includes(kind)) return new URL(identifier).hostname.toLowerCase();
  const endpointHost = getSourceAdapter(kind as SourceKind).endpointHost.toLowerCase();
  return endpointHost.startsWith('*.') ? endpointHost.slice(2) : endpointHost;
}

export function claimDueSourceCrawl(workerId: string, nowMs = Date.now()): SourceCrawlTask | null {
  const client = getDatabase().sqlite;
  const now = new Date(nowMs).toISOString();
  const leaseExpiresAt = new Date(nowMs + LEASE_MS).toISOString();
  return client.transaction(() => {
    const schedule = client.prepare('SELECT enabled FROM scheduled_tasks WHERE id = ?').get(TASK_ID) as { enabled: number } | undefined;
    if (!schedule?.enabled) return null;
    client.prepare(`
      INSERT OR IGNORE INTO source_crawl_state (source_configuration_id, crawl_tier, next_crawl_at, updated_at)
      SELECT id, 'active', ?, ? FROM source_configurations
      WHERE enabled = 1
        AND id NOT IN (SELECT source_configuration_id FROM source_crawl_state)
      ORDER BY created_at LIMIT 50
    `).run(now, now);

    if (!shardAssignmentsInitialized) {
      const configured = client.prepare(`
        SELECT state.source_configuration_id AS sourceId, source.kind, source.identifier
        FROM source_crawl_state state JOIN source_configurations source ON source.id = state.source_configuration_id
      `).all() as Array<{ sourceId: string; kind: string; identifier: string }>;
      const assign = client.prepare('UPDATE source_crawl_state SET crawl_shard = ?, crawl_host = ? WHERE source_configuration_id = ?');
      for (const source of configured) assign.run(assignedShard(source.kind, source.identifier), sourceHostKey(source.kind, source.identifier), source.sourceId);
      shardAssignmentsInitialized = true;
    }
    const unassigned = client.prepare(`
      SELECT state.source_configuration_id AS sourceId, source.kind, source.identifier
      FROM source_crawl_state state JOIN source_configurations source ON source.id = state.source_configuration_id
      WHERE state.crawl_host = '' AND source.enabled = 1 LIMIT 100
    `).all() as Array<{ sourceId: string; kind: string; identifier: string }>;
    for (const source of unassigned) {
      client.prepare('UPDATE source_crawl_state SET crawl_host = ?, crawl_shard = ? WHERE source_configuration_id = ? AND crawl_host = \'\'')
        .run(sourceHostKey(source.kind, source.identifier), assignedShard(source.kind, source.identifier), source.sourceId);
    }

    const candidates = client.prepare(`
      SELECT state.source_configuration_id AS sourceId, source.kind AS sourceKind,
        source.display_name AS sourceName, source.identifier AS identifier,
        state.crawl_tier AS crawlTier, state.consecutive_failures AS consecutiveFailures,
        state.zero_job_streak AS zeroJobStreak, task.interval_minutes AS intervalMinutes,
        state.crawl_host AS crawlHost
      FROM source_crawl_state state
      JOIN source_configurations source ON source.id = state.source_configuration_id
      JOIN scheduled_tasks task ON task.id = ?
      LEFT JOIN source_crawl_host_state host ON host.crawl_host = state.crawl_host
      WHERE source.enabled = 1
        AND (
          source.kind IN ('greenhouse','lever','ashby','breezy','recruitee','teamtailor','workday','smartrecruiters','workable','personio','jobicy','remoteok','adzuna','usajobs','careeronestop','jooble','himalayas','remotive')
          OR EXISTS (
            SELECT 1 FROM source_access_policies policy
            WHERE policy.source_configuration_id = source.id
              AND policy.status = 'approved'
              AND (policy.approval_expires_at IS NULL OR policy.approval_expires_at > ?)
          )
        )
        AND (? = 1 OR state.crawl_shard = ?) AND state.next_crawl_at <= ?
        AND (state.lease_expires_at IS NULL OR state.lease_expires_at <= ?)
        AND (host.next_start_at IS NULL OR host.next_start_at <= ?)
        AND (
          SELECT COUNT(*) FROM source_crawl_state active
          WHERE active.crawl_host = state.crawl_host AND active.lease_expires_at > ?
        ) < ?
      ORDER BY CASE state.crawl_tier WHEN 'hot' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,
        state.next_crawl_at, source.created_at
    `).all(TASK_ID, now, isClusterManaged() ? 1 : 0, QUEUE_SHARD_INDEX, now, now, now, now, SOURCE_CRAWL_HOST_CONCURRENCY) as Array<SourceCrawlTask & { crawlHost: string }>;
    const source = candidates.find((candidate) => !isClusterManaged()
      || clusterSourceOwnedByThisNode(candidate.sourceKind, candidate.identifier));
    if (!source) return null;
    const state = client.prepare(`
      UPDATE source_crawl_state SET lease_owner = ?, lease_expires_at = ?, last_attempt_at = ?, updated_at = ?
      WHERE source_configuration_id = ? AND crawl_host = ?
        AND (lease_expires_at IS NULL OR lease_expires_at <= ?)
    `).run(workerId, leaseExpiresAt, now, now, source.sourceId, source.crawlHost, now);
    if (state.changes !== 1) return null;
    client.prepare(`
      INSERT INTO source_crawl_host_state (crawl_host, next_start_at, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(crawl_host) DO UPDATE SET next_start_at = excluded.next_start_at, updated_at = excluded.updated_at
    `).run(source.crawlHost, new Date(nowMs + SOURCE_CRAWL_SPACING_MS).toISOString(), now);
    return source;
  }).immediate();
}


export function releaseSourceCrawlClaim(task: SourceCrawlTask, workerId: string, delayMs = 15000, nowMs = Date.now()): void {
  const now = new Date(nowMs).toISOString();
  const next = new Date(nowMs + Math.max(1000, Math.min(120000, delayMs))).toISOString();
  getDatabase().sqlite.prepare(`
    UPDATE source_crawl_state SET lease_owner = NULL, lease_expires_at = NULL,
      next_crawl_at = CASE WHEN next_crawl_at < ? THEN ? ELSE next_crawl_at END,
      updated_at = ?
    WHERE source_configuration_id = ? AND lease_owner = ?
  `).run(next, next, now, task.sourceId, workerId);
}

export function heartbeatSourceCrawl(task: SourceCrawlTask, workerId: string, nowMs = Date.now()): void {
  const now = new Date(nowMs).toISOString();
  const expires = new Date(nowMs + LEASE_MS).toISOString();
  const client = getDatabase().sqlite;
  client.prepare(`
    UPDATE source_crawl_state SET lease_expires_at = ?, updated_at = ?
    WHERE source_configuration_id = ? AND lease_owner = ?
  `).run(expires, now, task.sourceId, workerId);
}

export function completeSourceCrawl(
  task: SourceCrawlTask,
  workerId: string,
  result: { success: boolean; jobsReturned: number; jobsRelevant?: number; error?: string | null },
  nowMs = Date.now()
): void {
  const now = new Date(nowMs);
  const timestamp = now.toISOString();
  const client = getDatabase().sqlite;
  const success = result.success;
  const jobCount = Math.max(0, Math.floor(result.jobsReturned));
  const relevantCount = Math.max(0, Math.floor(result.jobsRelevant ?? jobCount));
  const failures = success ? 0 : task.consecutiveFailures + 1;
  const zeroStreak = success && jobCount > 0 ? 0 : success ? task.zeroJobStreak + 1 : task.zeroJobStreak;
  const permanentlyUnavailable = !success && failures >= 3 && /\bHTTP\s+(?:404|410)\b/i.test(result.error ?? '');
  const tier: SourceCrawlTask['crawlTier'] = !success && failures >= 5
    ? 'cold'
    : success && jobCount >= 20 && relevantCount >= 5
      ? 'hot'
      : success && zeroStreak >= 3
        ? 'cold'
        : success ? 'active' : task.crawlTier;
  const cursorRow = client.prepare('SELECT cursor_json AS cursorJson FROM source_crawl_state WHERE source_configuration_id = ?')
    .get(task.sourceId) as { cursorJson: string | null } | undefined;
  let hasContinuation = false;
  if (success && cursorRow?.cursorJson) {
    try {
      const cursor = JSON.parse(cursorRow.cursorJson) as { version?: number; phase?: string; pending?: unknown; pendingSitemaps?: unknown };
      hasContinuation = cursor.version === 2
        ? cursor.phase === 'crawling'
        : cursor.version === 1 && (
          Array.isArray(cursor.pending) && cursor.pending.length > 0
          || Array.isArray(cursor.pendingSitemaps) && cursor.pendingSitemaps.length > 0
        );
    } catch { /* A damaged cursor is handled by the next source crawl. */ }
  }
  const retryBaseMinutes = tier === 'cold' ? 10080 : Math.min(15 * (2 ** Math.min(failures - 1, 6)), 1440);
  const jitteredRetryMinutes = Math.max(1, Math.round(retryBaseMinutes * randomInt(75, 126) / 100));
  const delayMinutes = success
    ? hasContinuation ? 1
      : tier === 'hot' ? Math.max(60, task.intervalMinutes)
        : tier === 'cold' ? Math.max(10080, task.intervalMinutes)
          : Math.max(1440, task.intervalMinutes)
    : jitteredRetryMinutes;
  const next = new Date(now.getTime() + delayMinutes * 60000).toISOString();
  client.prepare(`
    UPDATE source_crawl_state SET crawl_tier = ?, next_crawl_at = ?,
      consecutive_failures = ?, zero_job_streak = ?,
      last_succeeded_at = CASE WHEN ? = 1 THEN ? ELSE last_succeeded_at END,
      last_job_count = ?, lease_owner = NULL, lease_expires_at = NULL, updated_at = ?
    WHERE source_configuration_id = ? AND lease_owner = ?
  `).run(tier, next, failures, zeroStreak, success ? 1 : 0, timestamp, jobCount, timestamp, task.sourceId, workerId);
  const nextDue = client.prepare(`
    SELECT MIN(state.next_crawl_at) AS nextRunAt
    FROM source_crawl_state state
    JOIN source_configurations source ON source.id = state.source_configuration_id
    WHERE source.enabled = 1
  `).get() as { nextRunAt: string | null };
  client.prepare('UPDATE scheduled_tasks SET last_completed_at = ?, last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?')
    .run(timestamp, success ? null : (result.error ?? 'Source crawl failed.').slice(0, 250), nextDue.nextRunAt, timestamp, TASK_ID);
  if (permanentlyUnavailable) {
    client.prepare("UPDATE source_configurations SET enabled = 0, last_error_at = ?, last_error_code = 'PERMANENTLY_UNAVAILABLE' WHERE id = ?")
      .run(timestamp, task.sourceId);
  }
}
