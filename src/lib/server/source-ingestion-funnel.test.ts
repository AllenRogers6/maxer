import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addSource, getSourceIngestionStats, getSourceIngestionStatsForSources, listSourceHealthHistory, listSourceHealthHistories, MAX_SOURCE_HEALTH_EVENTS, pruneSourceHealthEvents } from './jobs.js';
import { getSourceAccessPolicies, getSourceAccessPolicy } from './source-access.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let dataDirectory: string | undefined;

beforeAll(() => {
  dataDirectory = mkdtempSync(join(tmpdir(), 'maxer-source-funnel-'));
  process.env.MAXER_DATA_DIR = dataDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (dataDirectory) rmSync(dataDirectory, { recursive: true, force: true });
});

describe('source ingestion funnel metrics', () => {
  it('keeps discovered, fetched, parsed, inserted, merged, rejected, and excluded counts distinct', () => {
    const source = addSource({ kind: 'greenhouse', displayName: 'Funnel fixture', identifier: 'funnel-fixture' });
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(
      'INSERT INTO source_health_events (source_configuration_id, status, started_at, completed_at, duration_ms, jobs_returned, jobs_discovered, jobs_fetched, jobs_parsed, jobs_stored, jobs_deduplicated, jobs_excluded, rejected_jobs, exclusion_reasons_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(source.id, 'success', now, now, 42, 22, 22, 18, 17, 12, 5, 3, 1, JSON.stringify({ 'Outside radius': 3 }));
    const stats = getSourceIngestionStats(source.id);
    expect(stats).toMatchObject({ jobsReturned: 22, jobsDiscovered: 22, jobsFetched: 18, jobsParsed: 17, jobsInserted: 12, jobsMerged: 5, jobsExcluded: 3, rejectedJobs: 1 });
    const history = listSourceHealthHistory(source.id);
    expect(history.events[0]).toMatchObject({ jobsDiscovered: 22, jobsFetched: 18 });
  });

  it('loads source health history and ingestion summaries in batches without changing results', () => {
    const first = addSource({ kind: 'greenhouse', displayName: 'Batch source one', identifier: 'batch-source-one' });
    const second = addSource({ kind: 'lever', displayName: 'Batch source two', identifier: 'batch-source-two' });
    const client = getDatabase().sqlite;
    const now = new Date().toISOString();
    const older = new Date(Date.now() - 60_000).toISOString();
    const insert = client.prepare(
      'INSERT INTO source_health_events (source_configuration_id, status, started_at, completed_at, duration_ms, jobs_returned, jobs_discovered, jobs_fetched, jobs_parsed, jobs_stored, jobs_deduplicated, jobs_excluded, rejected_jobs, exclusion_reasons_json, error_code, error_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insert.run(first.id, 'success', older, older, 80, 20, 22, 18, 17, 12, 5, 3, 1, JSON.stringify({ 'Outside radius': 3 }), null, null);
    insert.run(first.id, 'failure', now, now, 120, 0, 0, 0, 0, 0, 0, 0, 0, '{}', 'FETCH_FAILED', 'Upstream timed out');
    insert.run(second.id, 'success', now, now, 45, 5, 5, 5, 4, 3, 1, 0, 0, JSON.stringify({}), null, null);

    const batchedStats = getSourceIngestionStatsForSources([first.id, second.id, first.id], 30);
    expect(batchedStats[first.id]).toEqual(getSourceIngestionStats(first.id, 30));
    expect(batchedStats[second.id]).toEqual(getSourceIngestionStats(second.id, 30));
    expect(getSourceIngestionStatsForSources([], 30)).toEqual({});

    const batchedHistory = listSourceHealthHistories([first.id, second.id, first.id], 1);
    expect(batchedHistory[first.id]).toEqual(listSourceHealthHistory(first.id, 1));
    expect(batchedHistory[second.id]).toEqual(listSourceHealthHistory(second.id, 1));
    expect(batchedHistory[first.id]?.events[0]).toMatchObject({
      status: 'failure',
      errorCode: 'FETCH_FAILED',
      errorMessage: 'Upstream timed out'
    });
    expect(listSourceHealthHistories([], 5)).toEqual({});
  });

  it('loads source access policies in batches and restores missing capability defaults', () => {
    const first = addSource({ kind: 'public_page', displayName: 'Policy batch one', identifier: 'https://one.example.test/careers' });
    const second = addSource({ kind: 'greenhouse', displayName: 'Policy batch two', identifier: 'policy-batch-two' });
    const client = getDatabase().sqlite;

    const expectedFirst = getSourceAccessPolicy(first.id);
    const expectedSecond = getSourceAccessPolicy(second.id);
    const policies = getSourceAccessPolicies([first.id, second.id, first.id, 'missing-source']);
    expect(policies[first.id]).toEqual(expectedFirst);
    expect(policies[second.id]).toEqual(expectedSecond);
    expect(policies['missing-source']).toBeNull();
    expect(getSourceAccessPolicies([])).toEqual({});

    const policy = client.prepare(
      'SELECT id FROM source_access_policies WHERE source_configuration_id = ?'
    ).get(first.id) as { id: string };
    client.prepare(
      "DELETE FROM source_access_capabilities WHERE policy_id = ? AND capability = 'jobs.fetch_details'"
    ).run(policy.id);

    const refreshed = getSourceAccessPolicies([first.id])[first.id];
    expect(refreshed?.capabilities.some((item) => item.capability === 'jobs.fetch_details')).toBe(true);
    expect(client.prepare(
      "SELECT COUNT(*) AS count FROM source_access_capabilities WHERE policy_id = ? AND capability = 'jobs.fetch_details'"
    ).get(policy.id)).toEqual({ count: 1 });

    client.prepare('DELETE FROM source_access_policies WHERE source_configuration_id = ?').run(second.id);
    const repaired = getSourceAccessPolicies([second.id])[second.id];
    expect(repaired).toMatchObject({
      sourceConfigurationId: second.id,
      sourceKind: 'greenhouse'
    });
    expect(client.prepare(
      'SELECT 1 FROM source_access_policies WHERE source_configuration_id = ?'
    ).get(second.id)).toBeDefined();
  });
  it('prunes managed source history to the newest bounded set', () => {
    const first = addSource({ kind: 'greenhouse', displayName: 'Retention source one', identifier: 'retention-source-one' });
    const second = addSource({ kind: 'lever', displayName: 'Retention source two', identifier: 'retention-source-two' });
    const client = getDatabase().sqlite;
    const insert = client.prepare(
      "INSERT INTO source_health_events (source_configuration_id, status, started_at, completed_at, duration_ms, jobs_returned) VALUES (?, 'success', ?, ?, 1, 0)"
    );
    const insertedIds: number[] = [];
    for (let index = 0; index < 5; index += 1) {
      const timestamp = new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString();
      const result = insert.run(index % 2 === 0 ? first.id : second.id, timestamp, timestamp);
      insertedIds.push(Number(result.lastInsertRowid));
    }

    pruneSourceHealthEvents(3);
    const retained = client.prepare('SELECT id FROM source_health_events ORDER BY id').all() as Array<{ id: number }>;
    expect(retained).toHaveLength(3);
    expect(retained.map((row) => row.id)).toEqual(insertedIds.slice(-3));
    expect(() => pruneSourceHealthEvents(0)).not.toThrow();
    expect(MAX_SOURCE_HEALTH_EVENTS).toBe(12_000);
  });


});
