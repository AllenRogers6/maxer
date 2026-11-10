import { getDatabase } from './db/index.js';

const TASK_ID = 'scheduled-search';
const HEARTBEAT_ACTIVE_MS = 90000;
const LEASE_MS = 120000;

export interface SearchSchedule {
  enabled: boolean;
  intervalMinutes: number;
  nextRunAt: string | null;
  lastCompletedAt: string | null;
  lastError: string | null;
  workerActive: boolean;
}

export interface ClaimedTask {
  id: string;
  intervalMinutes: number;
  attempts: number;
}

export function getSearchSchedule(): SearchSchedule {
  const client = getDatabase().sqlite;
  const task = client.prepare('SELECT enabled, interval_minutes, next_run_at, last_completed_at, last_error FROM scheduled_tasks WHERE id = ?')
    .get(TASK_ID) as { enabled: number; interval_minutes: number; next_run_at: string | null; last_completed_at: string | null; last_error: string | null } | undefined;
  const heartbeat = client.prepare('SELECT MAX(heartbeat_at) AS heartbeat_at FROM worker_heartbeats').get() as { heartbeat_at: string | null };
  const heartbeatAt = heartbeat.heartbeat_at ? Date.parse(heartbeat.heartbeat_at) : 0;
  return {
    enabled: Boolean(task?.enabled),
    intervalMinutes: task?.interval_minutes ?? 1440,
    nextRunAt: task?.next_run_at ?? null,
    lastCompletedAt: task?.last_completed_at ?? null,
    lastError: task?.last_error ?? null,
    workerActive: heartbeatAt > 0 && Date.now() - heartbeatAt < HEARTBEAT_ACTIVE_MS
  };
}

export function updateSearchSchedule(enabled: boolean, intervalMinutes: number): void {
  const now = new Date();
  const timestamp = now.toISOString();
  const nextRunAt = enabled ? new Date(now.getTime() + intervalMinutes * 60000).toISOString() : null;
  getDatabase().sqlite.prepare(`
    INSERT INTO scheduled_tasks (id, task_type, enabled, interval_minutes, next_run_at, created_at, updated_at)
    VALUES (?, 'search', ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, interval_minutes = excluded.interval_minutes,
      next_run_at = excluded.next_run_at, lease_owner = NULL, lease_expires_at = NULL, attempts = 0,
      last_error = NULL, updated_at = excluded.updated_at
  `).run(TASK_ID, enabled ? 1 : 0, intervalMinutes, nextRunAt, timestamp, timestamp);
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

export function claimDueTask(workerId: string): ClaimedTask | null {
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();
  const leaseExpiresAt = new Date(Date.now() + LEASE_MS).toISOString();
  return client.transaction(() => {
    const task = client.prepare(`
      SELECT id, interval_minutes, attempts FROM scheduled_tasks
      WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?
        AND (lease_expires_at IS NULL OR lease_expires_at <= ?)
      ORDER BY next_run_at LIMIT 1
    `).get(now, now) as { id: string; interval_minutes: number; attempts: number } | undefined;
    if (!task) return null;
    const result = client.prepare(`
      UPDATE scheduled_tasks SET lease_owner = ?, lease_expires_at = ?, updated_at = ?
      WHERE id = ? AND enabled = 1 AND (lease_expires_at IS NULL OR lease_expires_at <= ?)
    `).run(workerId, leaseExpiresAt, now, task.id, now);
    return result.changes === 1 ? { id: task.id, intervalMinutes: task.interval_minutes, attempts: task.attempts } : null;
  }).immediate();
}

export function completeTask(task: ClaimedTask, workerId: string): void {
  const now = new Date();
  const completedAt = now.toISOString();
  const nextRunAt = new Date(now.getTime() + task.intervalMinutes * 60000).toISOString();
  getDatabase().sqlite.prepare(`
    UPDATE scheduled_tasks SET next_run_at = ?, lease_owner = NULL, lease_expires_at = NULL,
      attempts = 0, last_error = NULL, last_completed_at = ?, updated_at = ?
    WHERE id = ? AND lease_owner = ?
  `).run(nextRunAt, completedAt, completedAt, task.id, workerId);
}

export function failTask(task: ClaimedTask, workerId: string, failure: unknown): void {
  const attempts = task.attempts + 1;
  const delayMinutes = Math.min(5 * (2 ** Math.min(attempts - 1, 4)), 60);
  const now = new Date();
  const timestamp = now.toISOString();
  const nextRunAt = new Date(now.getTime() + delayMinutes * 60000).toISOString();
  const message = failure instanceof Error ? failure.message.slice(0, 250) : 'Scheduled search failed.';
  getDatabase().sqlite.prepare(`
    UPDATE scheduled_tasks SET next_run_at = ?, lease_owner = NULL, lease_expires_at = NULL,
      attempts = ?, last_error = ?, updated_at = ?
    WHERE id = ? AND lease_owner = ?
  `).run(nextRunAt, attempts, message, timestamp, task.id, workerId);
}
