import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addSource } from './jobs.js';
import { claimDueSourceCrawl, completeSourceCrawl, getSearchSchedule, updateSearchSchedule } from './scheduler.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-scheduler-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function resetCrawlState(): void {
  const client = getDatabase().sqlite;
  updateSearchSchedule(false, 60);
  client.prepare('UPDATE source_configurations SET enabled = 0').run();
  client.prepare('DELETE FROM source_crawl_state').run();
  client.prepare("UPDATE source_crawl_control SET next_start_at = NULL, lease_owner = NULL, lease_expires_at = NULL WHERE id = 'primary'").run();
}

describe('tiered source crawler', () => {
  it('leases one enabled board at a time and spaces requests between boards', () => {
    resetCrawlState();
    const client = getDatabase().sqlite;
    const first = addSource({ kind: 'greenhouse', displayName: 'Crawl First Board', identifier: 'crawl-first-board' });
    const second = addSource({ kind: 'lever', displayName: 'Crawl Second Board', identifier: 'crawl-second-board' });
    updateSearchSchedule(true, 60);
    const now = Date.now();
    const task = claimDueSourceCrawl('worker-one', now);
    expect(task).not.toBeNull();
    expect([first.id, second.id]).toContain(task?.sourceId);
    expect(claimDueSourceCrawl('worker-two', now + 1000)).toBeNull();
    completeSourceCrawl(task!, 'worker-one', { success: true, jobsReturned: 35, jobsRelevant: 12 }, now + 2000);
    const state = client.prepare('SELECT crawl_tier AS tier, next_crawl_at AS nextCrawlAt FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(task?.sourceId) as { tier: string; nextCrawlAt: string };
    expect(state.tier).toBe('hot');
    expect(Date.parse(state.nextCrawlAt)).toBe(now + 2000 + 60 * 60 * 1000);
    const next = claimDueSourceCrawl('worker-two', now + 15000);
    expect(next).not.toBeNull();
    expect(next?.sourceId).not.toBe(task?.sourceId);
    updateSearchSchedule(false, 60);
  });



  it('backs a board off weekly after five consecutive fetch failures', () => {
    resetCrawlState();
    const source = addSource({ kind: 'greenhouse', displayName: 'Dead Board', identifier: 'dead-crawl-board' });
    const client = getDatabase().sqlite;
    const now = Date.now();
    client.prepare(`
      INSERT INTO source_crawl_state (
        source_configuration_id, crawl_tier, next_crawl_at, consecutive_failures, updated_at
      ) VALUES (?, 'active', ?, 4, ?)
    `).run(source.id, new Date(now).toISOString(), new Date(now).toISOString());
    updateSearchSchedule(true, 60);
    const task = claimDueSourceCrawl('worker', now);
    expect(task?.consecutiveFailures).toBe(4);
    completeSourceCrawl(task!, 'worker', { success: false, jobsReturned: 0, error: 'Board unavailable.' }, now);
    const state = client.prepare('SELECT crawl_tier AS tier, consecutive_failures AS failures, next_crawl_at AS nextCrawlAt FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { tier: string; failures: number; nextCrawlAt: string };
    expect(state.tier).toBe('cold');
    expect(state.failures).toBe(5);
    expect(Date.parse(state.nextCrawlAt)).toBe(now + 7 * 24 * 60 * 60 * 1000);
    updateSearchSchedule(false, 60);
  });

  it('does not promote high-volume but irrelevant boards to the hot tier', () => {
    resetCrawlState();
    const source = addSource({ kind: 'greenhouse', displayName: 'Irrelevant Board', identifier: 'irrelevant-crawl-board' });
    const now = Date.now();
    const client = getDatabase().sqlite;
    client.prepare(`
      INSERT INTO source_crawl_state (source_configuration_id, crawl_tier, next_crawl_at, updated_at)
      VALUES (?, 'active', ?, ?)
    `).run(source.id, new Date(now).toISOString(), new Date(now).toISOString());
    updateSearchSchedule(true, 60);
    const task = claimDueSourceCrawl('worker', now);
    expect(task?.sourceId).toBe(source.id);
    completeSourceCrawl(task!, 'worker', { success: true, jobsReturned: 80, jobsRelevant: 1 }, now);
    const state = client.prepare('SELECT crawl_tier AS tier FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { tier: string };
    expect(state.tier).toBe('active');
    updateSearchSchedule(false, 60);
  });

  it('moves quiet sources to weekly crawls after three empty results', () => {
    resetCrawlState();
    const source = addSource({ kind: 'greenhouse', displayName: 'Quiet Board', identifier: 'quiet-crawl-board' });
    const client = getDatabase().sqlite;
    const now = Date.now();
    client.prepare(`
      INSERT INTO source_crawl_state (source_configuration_id, crawl_tier, next_crawl_at, zero_job_streak, updated_at)
      VALUES (?, 'active', ?, 2, ?)
    `).run(source.id, new Date(now).toISOString(), new Date(now).toISOString());
    updateSearchSchedule(true, 60);
    const claimed = claimDueSourceCrawl('worker', now);
    expect(claimed?.sourceId).toBe(source.id);
    completeSourceCrawl({ ...claimed!, zeroJobStreak: 2 }, 'worker', { success: true, jobsReturned: 0 }, now);
    const state = client.prepare('SELECT crawl_tier AS tier, zero_job_streak AS zeroStreak, next_crawl_at AS nextCrawlAt FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { tier: string; zeroStreak: number; nextCrawlAt: string };
    expect(state.tier).toBe('cold');
    expect(state.zeroStreak).toBe(3);
    expect(Date.parse(state.nextCrawlAt)).toBe(now + 7 * 24 * 60 * 60 * 1000);
    updateSearchSchedule(false, 60);
  });

  it('backs off consecutive failures without disabling an employer board', () => {
    resetCrawlState();
    const source = addSource({ kind: 'greenhouse', displayName: 'Unstable Board', identifier: 'unstable-crawl-board' });
    const client = getDatabase().sqlite;
    const now = Date.now();
    client.prepare(`
      INSERT INTO source_crawl_state (source_configuration_id, crawl_tier, next_crawl_at, updated_at)
      VALUES (?, 'active', ?, ?)
    `).run(source.id, new Date(now).toISOString(), new Date(now).toISOString());
    updateSearchSchedule(true, 60);
    const task = claimDueSourceCrawl('worker', now);
    expect(task?.sourceId).toBe(source.id);
    completeSourceCrawl(task!, 'worker', { success: false, jobsReturned: 0, error: 'Upstream unavailable.' }, now);
    const state = client.prepare('SELECT consecutive_failures AS failures, next_crawl_at AS nextCrawlAt FROM source_crawl_state WHERE source_configuration_id = ?')
      .get(source.id) as { failures: number; nextCrawlAt: string };
    expect(state.failures).toBe(1);
    expect(Date.parse(state.nextCrawlAt)).toBe(now + 15 * 60 * 1000);
    expect(client.prepare('SELECT enabled FROM source_configurations WHERE id = ?').get(source.id)).toEqual({ enabled: 1 });
    expect(getSearchSchedule().lastError).toBe('Upstream unavailable.');
    updateSearchSchedule(false, 60);
  });

  it('eventually seeds enabled boards beyond the first fifty', () => {
    resetCrawlState();
    const sources = Array.from({ length: 51 }, (_, index) => addSource({
      kind: 'greenhouse',
      displayName: 'Queued Board ' + index,
      identifier: 'queued-board-' + index
    }));
    updateSearchSchedule(true, 60);
    const client = getDatabase().sqlite;
    const first = claimDueSourceCrawl('worker-one');
    expect(first).not.toBeNull();
    const initialCount = (client.prepare('SELECT COUNT(*) AS count FROM source_crawl_state').get() as { count: number }).count;
    expect(initialCount).toBe(50);
    completeSourceCrawl(first!, 'worker-one', { success: true, jobsReturned: 0 });
    const second = claimDueSourceCrawl('worker-two', Date.now() + 16000);
    expect(second).not.toBeNull();
    const allQueuedCount = (client.prepare('SELECT COUNT(*) AS count FROM source_crawl_state').get() as { count: number }).count;
    expect(allQueuedCount).toBe(51);
    updateSearchSchedule(false, 60);
    expect(sources).toHaveLength(51);
  });

  it('does not claim or schedule board work while automatic crawling is disabled', () => {
    resetCrawlState();
    expect(claimDueSourceCrawl('worker')).toBeNull();
    expect(getSearchSchedule().enabled).toBe(false);
  });
});
