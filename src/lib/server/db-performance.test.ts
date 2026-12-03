import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { getDatabase } from './db/index.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalDatabaseKey = process.env.MAXER_DATABASE_KEY;
let testDirectory: string | undefined;

beforeAll(() => {
  process.env.MAXER_DATABASE_KEY = randomBytes(32).toString('hex');
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-db-performance-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalDatabaseKey === undefined) delete process.env.MAXER_DATABASE_KEY;
  else process.env.MAXER_DATABASE_KEY = originalDatabaseKey;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('SQLite runtime and hot query plans', () => {
  it('clears the database key from the process environment after opening the database', () => {
    expect(process.env.MAXER_DATABASE_KEY).toBeUndefined();
  });

  it('enables WAL, foreign keys, and a bounded busy timeout', () => {
    const client = getDatabase().sqlite;
    expect(client.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(client.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(client.pragma('busy_timeout', { simple: true })).toBe(5000);
  });

  it('uses the application history index for batched application history reads', () => {
    const plan = getDatabase().sqlite.prepare(`
      EXPLAIN QUERY PLAN
      SELECT event.application_id, event.from_status, event.to_status, event.occurred_at
      FROM applications application
      JOIN application_status_events event ON event.application_id = application.id
      ORDER BY application.id ASC, event.occurred_at ASC
    `).all() as Array<{ detail: string }>;
    expect(plan.map((row) => row.detail).join('\\n')).toContain('application_events_app_idx');
  });

  it('uses the custom feed history index for batched per-feed reads', () => {
    const plan = getDatabase().sqlite.prepare(`
      EXPLAIN QUERY PLAN
      WITH ranked AS (
        SELECT id, feed_id,
          ROW_NUMBER() OVER (PARTITION BY feed_id ORDER BY id DESC) AS row_number
        FROM custom_feed_health_events
        WHERE feed_id IN (?, ?)
      )
      SELECT id, feed_id FROM ranked WHERE row_number <= ? ORDER BY feed_id, id DESC
    `).all('feed-a', 'feed-b', 6) as Array<{ detail: string }>;
    expect(plan.some((row) => row.detail.includes('custom_feed_health_history_feed_idx'))).toBe(true);
  });

  it('uses date-indexed source health history for recent ingestion summaries', () => {
    const client = getDatabase().sqlite;
    const summaryPlan = client.prepare(`
      EXPLAIN QUERY PLAN
      SELECT source_configuration_id, COUNT(*), MAX(completed_at)
      FROM source_health_events
      WHERE source_configuration_id IN (?, ?) AND completed_at >= ?
      GROUP BY source_configuration_id
    `).all('source-a', 'source-b', '2026-01-01T00:00:00.000Z') as Array<{ detail: string }>;
    expect(summaryPlan.some((row) => row.detail.includes('source_health_stats_source_date_idx'))).toBe(true);

    const historyPlan = client.prepare(`
      EXPLAIN QUERY PLAN
      SELECT id FROM source_health_events
      WHERE source_configuration_id = ? ORDER BY id DESC LIMIT 6
    `).all('source-a') as Array<{ detail: string }>;
    expect(historyPlan.some((row) => row.detail.includes('source_health_history_source_idx'))).toBe(true);
  });

  it.each([
    [
      'job_source_records',
      'job_source_job_recent_idx',
      'SELECT apply_url, source_url FROM job_source_records WHERE job_posting_id = ? ORDER BY retrieved_at DESC, id DESC'
    ],
    [
      'custom_feed_job_records',
      'custom_feed_job_recent_idx',
      'SELECT apply_url, source_url FROM custom_feed_job_records WHERE job_posting_id = ? ORDER BY retrieved_at DESC, id DESC'
    ],
    [
      'federated_job_records',
      'federated_job_records_posting_recent_idx',
      'SELECT apply_url, source_url FROM federated_job_records WHERE job_posting_id = ? ORDER BY last_synced_at DESC, origin_node_id, remote_job_id'
    ]
  ])('uses the recent lookup index for %s', (_table, indexName, query) => {
    const plan = getDatabase().sqlite.prepare('EXPLAIN QUERY PLAN ' + query).all('plan-job') as Array<{ detail: string }>;
    expect(plan.map((row) => row.detail).join('\n')).toContain(indexName);
  });
});
