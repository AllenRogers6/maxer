import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addSource, getSourceIngestionStats, listSourceHealthHistory } from './jobs.js';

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
});
