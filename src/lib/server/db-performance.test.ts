import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-db-performance-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('SQLite runtime and hot query plans', () => {
  it('enables WAL, foreign keys, and a bounded busy timeout', () => {
    const client = getDatabase().sqlite;
    expect(client.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(client.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(client.pragma('busy_timeout', { simple: true })).toBe(5000);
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
